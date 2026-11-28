using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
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
        return await users.CheckPasswordAsync(user, password) ? user : null;
    }
}
