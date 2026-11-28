using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using RtCareFlow.App.Data;
using RtCareFlow.App.Domain;

namespace RtCareFlow.App.Auth;

/// <summary>
/// Checks a user name + password against one identity source. The login endpoint asks every enabled provider
/// in order (LDAP first when enabled, then the local Identity store) and signs in the first match.
/// </summary>
public interface ILoginProvider
{
    string Name { get; }
    bool IsEnabled { get; }
    /// <summary>The matching active <see cref="User"/> row, or null when the credentials don't match.</summary>
    Task<User?> AuthenticateAsync(string userName, string password, CancellationToken ct = default);
}

/// <summary>Users with a password hash in our own database (ASP.NET Core Identity).</summary>
public sealed class LocalLoginProvider(AppDbContext db, UserManager<User> users) : ILoginProvider
{
    public string Name => "local";
    public bool IsEnabled => true;

    public async Task<User?> AuthenticateAsync(string userName, string password, CancellationToken ct = default)
    {
        var user = await db.Users.FirstOrDefaultAsync(u => u.UserName == userName && u.IsActive, ct);
        if (user?.PasswordHash is null) return null;
        // Brute-force guard (AuthModule: 10 wrong passwords → 5 minutes locked). A locked account answers like a wrong
        // password, so the login doesn't tell which user names exist.
        if (await users.IsLockedOutAsync(user)) return null;
        if (await users.CheckPasswordAsync(user, password))
        {
            if (user.AccessFailedCount > 0) await users.ResetAccessFailedCountAsync(user);
            return user;
        }
        // Seeded and migrated rows weren't created through UserManager, so lockout may still be off for them.
        if (!user.LockoutEnabled) await users.SetLockoutEnabledAsync(user, true);
        await users.AccessFailedAsync(user);
        return null;
    }
}

/// <summary>Config section <c>Auth:Ldap</c>. Off by default.</summary>
public sealed class LdapOptions
{
    public bool Enabled { get; set; }
    /// <summary>e.g. "ldaps://dc01.mou.local:636"</summary>
    public string? Url { get; set; }
    /// <summary>Bind DN template, e.g. "{0}@mou.local" or "CN={0},OU=Users,DC=mou,DC=local".</summary>
    public string? UserDnFormat { get; set; }
    public string? SearchBase { get; set; }
    /// <summary>AD group DN → Role.Name, e.g. "CN=RT-Fyzici,…" → "MedicalPhysicist".</summary>
    public Dictionary<string, string> GroupRoleMap { get; set; } = [];
}

/// <summary>
/// Stub for on-prem Active Directory via LDAP bind (next iteration of lane B). When enabled it only logs that it is
/// not implemented and declines, so the local provider still works. The real version binds as the user,
/// reads memberOf, maps groups to a role via <see cref="LdapOptions.GroupRoleMap"/> and upserts the User row
/// (matched on ExternalId = sAMAccountName).
/// </summary>
public sealed class LdapLoginProvider(IOptions<LdapOptions> options, ILogger<LdapLoginProvider> log) : ILoginProvider
{
    public string Name => "ldap";
    public bool IsEnabled => options.Value.Enabled;

    public Task<User?> AuthenticateAsync(string userName, string password, CancellationToken ct = default)
    {
        log.LogWarning("LDAP login is enabled but not implemented yet; falling back to local accounts");
        return Task.FromResult<User?>(null);
    }
}
