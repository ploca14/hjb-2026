using System.Net.Security;
using System.Security.Cryptography.X509Certificates;
using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using Novell.Directory.Ldap;
using RtCareFlow.App.Data;
using RtCareFlow.App.Domain;
using RtCareFlow.App.Events;

namespace RtCareFlow.App.Auth;

public sealed class LdapOptions
{
    public bool Enabled { get; set; }
    public string? Url { get; set; }
    public string? UserDnFormat { get; set; }
    public string? SearchBase { get; set; }
    public string? TrustedCaFile { get; set; }
    public Dictionary<string, string> GroupRoleMap { get; set; } = [];

    public bool IsValid() => !Enabled ||
        (Uri.TryCreate(Url, UriKind.Absolute, out var url) && url.Scheme == "ldaps" && url.Host.Length > 0 &&
         url.UserInfo.Length == 0 && url.AbsolutePath is "" or "/" && url.Query.Length == 0 && url.Fragment.Length == 0 &&
         UserDnFormat?.Contains("{0}", StringComparison.Ordinal) == true && !string.IsNullOrWhiteSpace(SearchBase) &&
         GroupRoleMap.Count > 0 && GroupRoleMap.All(pair => !string.IsNullOrWhiteSpace(pair.Value)));
}

/// <summary>Authenticates over LDAPS and maps direct AD group membership to one RT-CareFlow role.</summary>
public sealed class LdapLoginProvider(
    IOptions<LdapOptions> options, AppDbContext db, IEventLog events, IAppClock clock, ILogger<LdapLoginProvider> log)
    : ILoginProvider
{
    private static readonly string[] Attributes = ["sAMAccountName", "givenName", "sn", "mail", "memberOf"];

    public string Name => "ldap";
    public bool IsEnabled => options.Value.Enabled;

    public async Task<User?> AuthenticateAsync(string userName, string password, CancellationToken ct = default)
    {
        userName = userName.Trim();
        // The same account name is interpolated into a DN/UPN and a search filter.
        if (!IsEnabled || userName.Length is < 1 or > 50 || password.Length == 0 ||
            userName.Any(c => !char.IsAsciiLetterOrDigit(c) && c is not ('.' or '_' or '-')))
            return null;

        var settings = options.Value;
        var entry = await FindUserAsync(settings, userName, password, ct);
        var account = entry?.GetStringValueOrDefault("sAMAccountName");
        if (entry is null || account is null || !account.Equals(userName, StringComparison.OrdinalIgnoreCase))
            return null;

        var groups = (entry.GetOrDefault("memberOf")?.StringValueArray ?? []).ToHashSet(StringComparer.OrdinalIgnoreCase);
        var mappedRoles = settings.GroupRoleMap.Where(pair => groups.Contains(pair.Key))
            .Select(pair => pair.Value.Trim()).Distinct(StringComparer.OrdinalIgnoreCase).ToArray();
        if (mappedRoles.Length != 1) return null;

        var role = await db.Roles.SingleOrDefaultAsync(r => r.Name == mappedRoles[0], ct);
        return role is null ? null : await ProvisionAsync(account, role.Id, entry, ct);
    }

    private async Task<LdapEntry?> FindUserAsync(LdapOptions settings, string userName, string password, CancellationToken ct)
    {
        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(ct);
        timeout.CancelAfter(TimeSpan.FromSeconds(5));
        var token = timeout.Token;
        try
        {
            var url = new Uri(settings.Url!);
            using var ca = string.IsNullOrWhiteSpace(settings.TrustedCaFile)
                ? null : X509CertificateLoader.LoadCertificateFromFile(settings.TrustedCaFile);
            var connectionOptions = new LdapConnectionOptions().UseSsl();
            if (ca is not null)
                connectionOptions.ConfigureRemoteCertificateValidationCallback((_, certificate, _, errors) =>
                    certificate is X509Certificate2 leaf && ValidateCertificate(leaf, ca, errors));

            using var connection = new LdapConnection(connectionOptions);
            await connection.ConnectAsync(url.IdnHost, url.IsDefaultPort ? 636 : url.Port, token);
            await connection.BindAsync(settings.UserDnFormat!.Replace("{0}", userName, StringComparison.Ordinal), password, token);
            var results = await connection.SearchAsync(settings.SearchBase!, LdapConnection.ScopeSub,
                $"(&(objectClass=person)(sAMAccountName={userName}))", Attributes, false, token);
            await using var entries = results.GetAsyncEnumerator(token);
            if (!await entries.MoveNextAsync()) return null;
            var entry = entries.Current;
            return await entries.MoveNextAsync() ? null : entry;
        }
        catch (LdapException e) when (e.ResultCode is LdapException.InvalidCredentials or LdapException.NoSuchObject)
        {
            return null;
        }
        catch (Exception e) when (!ct.IsCancellationRequested &&
            e is LdapException or IOException or System.Net.Sockets.SocketException or
                System.Security.Authentication.AuthenticationException or System.Security.Cryptography.CryptographicException or
                UnauthorizedAccessException or OperationCanceledException)
        {
            log.LogWarning("Directory login unavailable ({ErrorType})", e.GetType().Name);
            return null;
        }
    }

    private static bool ValidateCertificate(X509Certificate2 leaf, X509Certificate2 ca, SslPolicyErrors errors)
    {
        if ((errors & ~SslPolicyErrors.RemoteCertificateChainErrors) != SslPolicyErrors.None) return false;
        using var chain = new X509Chain();
        chain.ChainPolicy.TrustMode = X509ChainTrustMode.CustomRootTrust;
        chain.ChainPolicy.CustomTrustStore.Add(ca);
        chain.ChainPolicy.ApplicationPolicy.Add(new System.Security.Cryptography.Oid("1.3.6.1.5.5.7.3.1")); // TLS server
        chain.ChainPolicy.RevocationMode = X509RevocationMode.NoCheck;
        return chain.Build(leaf);
    }

    private async Task<User?> ProvisionAsync(string account, int roleId, LdapEntry entry, CancellationToken ct)
    {
        var normalized = account.ToUpperInvariant();
        var existing = await db.Users.SingleOrDefaultAsync(u => u.NormalizedUserName == normalized, ct);
        if (existing is not null) return await UpdateDirectoryRoleAsync(existing, roleId, ct);

        var firstName = entry.GetStringValueOrDefault("givenName")?.Trim() ?? "";
        var lastName = entry.GetStringValueOrDefault("sn")?.Trim() ?? "";
        var email = entry.GetStringValueOrDefault("mail")?.Trim();
        if (firstName.Length > 100 || lastName.Length > 100 || email?.Length > 256) return null;
        var user = new User
        {
            UserName = account,
            NormalizedUserName = normalized,
            FirstName = firstName,
            LastName = firstName.Length + lastName.Length == 0 ? account : lastName,
            Email = email,
            NormalizedEmail = email?.ToUpperInvariant(),
            ExternalId = account,
            RoleId = roleId,
            SecurityStamp = Guid.NewGuid().ToString("N"),
            CreatedAt = clock.UtcNow,
        };
        try
        {
            await using var tx = await db.Database.BeginTransactionAsync(ct);
            db.Users.Add(user);
            await db.SaveChangesAsync(ct);
            events.Append(EventTypes.UserCreated, nameof(User), user.Id, data: new { source = Name }, changes:
            [
                new FieldChange("userName", null, user.UserName),
                new FieldChange("roleId", null, user.RoleId),
            ]);
            await db.SaveChangesAsync(ct);
            await tx.CommitAsync(ct);
            return user;
        }
        catch (DbUpdateException e) when (e.InnerException is SqlException { Number: 2601 or 2627 } && user.Id == 0)
        {
            // Another login can provision the same account between the lookup and insert.
            db.Entry(user).State = EntityState.Detached;
            existing = await db.Users.SingleAsync(u => u.NormalizedUserName == normalized, ct);
            return await UpdateDirectoryRoleAsync(existing, roleId, ct);
        }
    }

    private async Task<User?> UpdateDirectoryRoleAsync(User user, int roleId, CancellationToken ct)
    {
        if (!user.IsActive || user.PasswordHash is not null) return null;
        if (user.RoleId == roleId) return user;

        var oldRoleId = user.RoleId;
        user.RoleId = roleId;
        user.UpdatedAt = clock.UtcNow;
        events.Append(EventTypes.UserUpdated, nameof(User), user.Id, data: new { source = Name },
            changes: [new FieldChange("roleId", oldRoleId, roleId)]);
        await db.SaveChangesAsync(ct);
        return user;
    }
}
