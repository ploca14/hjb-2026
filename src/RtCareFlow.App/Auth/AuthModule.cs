using System.Security.Claims;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using RtCareFlow.App.Data;
using RtCareFlow.App.Domain;
using RtCareFlow.App.Events;

namespace RtCareFlow.App.Auth;

/// <summary>Lane B: Identity + cookie auth, permission policies, users and roles.</summary>
public static class AuthModule
{
    public const string PolicyPrefix = "perm:";

    public static IServiceCollection AddAuth(this IServiceCollection services, IConfiguration config)
    {
        // Local accounts only for now: AD/LDAP is a stub. Fail at startup instead of silently ignoring the setting.
        if (config.GetValue<bool>("Auth:Ldap:Enabled"))
            throw new InvalidOperationException("LDAP login is not implemented yet. Remove Auth:Ldap:Enabled and use local " +
                                                "accounts (Active Directory login is added once MOÚ provides a test account).");

        services.AddIdentityCore<User>(o =>
            {
                // Password policy (one rule everywhere: login seed, admin screens, self-service change): length only.
                o.Password.RequiredLength = MinPasswordLength;
                o.Password.RequireNonAlphanumeric = false;
                o.Password.RequireDigit = false;
                o.Password.RequireLowercase = false;
                o.Password.RequireUppercase = false;
                o.User.RequireUniqueEmail = false;
                o.Lockout.AllowedForNewUsers = true;
                o.Lockout.MaxFailedAccessAttempts = 10;
                o.Lockout.DefaultLockoutTimeSpan = TimeSpan.FromMinutes(5);
            })
            .AddEntityFrameworkStores<AppDbContext>()
            .AddErrorDescriber<CzechIdentityErrorDescriber>()
            .AddSignInManager();

        services.AddAuthentication(IdentityConstants.ApplicationScheme).AddIdentityCookies();
        services.ConfigureApplicationCookie(o =>
        {
            o.Cookie.Name = "rtcf.auth";
            o.Cookie.SameSite = SameSiteMode.Lax;
            // Secure whenever the request is HTTPS. Behind the TLS proxy that is known from X-Forwarded-Proto
            // (UseForwardedHeaders); plain-HTTP local and demo runs keep working.
            o.Cookie.SecurePolicy = CookieSecurePolicy.SameAsRequest;
            // Idle timeout: every request re-issues the cookie (SessionValidator), so it expires after this long without one.
            o.ExpireTimeSpan = TimeSpan.FromMinutes(Math.Max(1, config.GetValue("Auth:IdleTimeoutMinutes", 30)));
            o.SlidingExpiration = true;
            // Every request: the user must still exist, be active and carry the current security stamp.
            o.Events.OnValidatePrincipal = SessionValidator.ValidateAsync;
            // SPA + API: answer 401/403 instead of redirecting to a login page.
            o.Events.OnRedirectToLogin = ctx => { ctx.Response.StatusCode = StatusCodes.Status401Unauthorized; return Task.CompletedTask; };
            o.Events.OnRedirectToAccessDenied = ctx => { ctx.Response.StatusCode = StatusCodes.Status403Forbidden; return Task.CompletedTask; };
        });

        // Cookies survive restarts: the Data Protection key ring lives in a folder (Auth:KeysPath).
        // A relative path is resolved against the app's base directory (/app in Docker, bin/… locally), never the
        // working directory: `dotnet run` uses the project folder, where ./data would be the source ./Data on macOS.
        var dataProtection = services.AddDataProtection().SetApplicationName("RtCareFlow");
        if (!BuildContext.IsOpenApiGeneration)
        {
            dataProtection.PersistKeysToFileSystem(new DirectoryInfo(KeysPath(config)));
            ProtectKeys(dataProtection, config);
        }

        services.AddScoped<IUserClaimsPrincipalFactory<User>, AppUserClaimsPrincipalFactory>();
        services.Configure<LdapOptions>(config.GetSection("Auth:Ldap"));
        // Order matters: the login endpoint tries LDAP (when enabled) before local accounts.
        services.AddScoped<ILoginProvider, LdapLoginProvider>();
        services.AddScoped<ILoginProvider, LocalLoginProvider>();
        services.AddScoped<UserAdminService>();

        services.AddAuthorization();
        services.AddSingleton<IAuthorizationPolicyProvider, PermissionPolicyProvider>();
        services.AddScoped<IAuthorizationHandler, PermissionHandler>();
        services.AddScoped<IPermissionService, PermissionService>();
        services.AddHttpContextAccessor();
        services.AddScoped<ICurrentActor, HttpCurrentActor>();
        return services;
    }

    /// <summary>The shortest allowed password.</summary>
    public const int MinPasswordLength = 12;

    /// <summary>
    /// Encrypts the key ring at rest: with the PKCS#12 certificate of <c>Auth:KeysCertificatePath</c> (+
    /// <c>Auth:KeysCertificatePassword</c>), otherwise with DPAPI on Windows. Elsewhere the keys are plain files, so
    /// the folder must be readable by the app user only (docs/NASAZENI.md). They only sign login cookies: defence in depth.
    /// </summary>
    public static void ProtectKeys(IDataProtectionBuilder builder, IConfiguration config)
    {
        if (config["Auth:KeysCertificatePath"] is { Length: > 0 } certPath)
        {
            var cert = System.Security.Cryptography.X509Certificates.X509CertificateLoader.LoadPkcs12FromFile(
                Path.GetFullPath(certPath, AppContext.BaseDirectory),
                config["Auth:KeysCertificatePassword"]);
            builder.ProtectKeysWithCertificate(cert);
        }
        else if (OperatingSystem.IsWindows())
        {
            builder.ProtectKeysWithDpapi();
        }
    }

    /// <summary>Folder of the Data Protection key ring (config <c>Auth:KeysPath</c>, default <c>data/keys</c>).</summary>
    public static string KeysPath(IConfiguration config) =>
        Path.GetFullPath(config["Auth:KeysPath"] is { Length: > 0 } path ? path : Path.Combine("data", "keys"), AppContext.BaseDirectory);

    public static IEndpointRouteBuilder MapAuthEndpoints(this IEndpointRouteBuilder app)
    {
        AuthEndpoints.Map(app);
        return app;
    }

    /// <summary>Requires the caller to hold <paramref name="permission"/> (a constant from <see cref="Permissions"/>).</summary>
    public static TBuilder RequirePermission<TBuilder>(this TBuilder builder, string permission)
        where TBuilder : IEndpointConventionBuilder =>
        builder.RequireAuthorization(PolicyPrefix + permission);

    public static int? GetUserId(this ClaimsPrincipal user) =>
        int.TryParse(user.FindFirstValue(ClaimTypes.NameIdentifier), out var id) ? id : null;
}

public record PermissionRequirement(string Permission) : IAuthorizationRequirement;

/// <summary>Turns "perm:series.read" policy names into a PermissionRequirement.</summary>
public sealed class PermissionPolicyProvider(IOptions<AuthorizationOptions> options) : DefaultAuthorizationPolicyProvider(options)
{
    public override async Task<AuthorizationPolicy?> GetPolicyAsync(string policyName)
    {
        if (!policyName.StartsWith(AuthModule.PolicyPrefix, StringComparison.Ordinal))
            return await base.GetPolicyAsync(policyName);
        return new AuthorizationPolicyBuilder()
            .RequireAuthenticatedUser()
            .AddRequirements(new PermissionRequirement(policyName[AuthModule.PolicyPrefix.Length..]))
            .Build();
    }
}

public sealed class PermissionHandler(IPermissionService permissions) : AuthorizationHandler<PermissionRequirement>
{
    protected override async Task HandleRequirementAsync(AuthorizationHandlerContext context, PermissionRequirement requirement)
    {
        if (context.User.GetUserId() is { } userId && await permissions.HasAsync(userId, requirement.Permission))
            context.Succeed(requirement);
    }
}

public interface IPermissionService
{
    Task<IReadOnlyCollection<string>> GetAsync(int userId, CancellationToken ct = default);
    Task<bool> HasAsync(int userId, string permission, CancellationToken ct = default);
}

/// <summary>Reads the user's role permissions from the DB (cached per request), so role edits apply at once.</summary>
public sealed class PermissionService(AppDbContext db) : IPermissionService
{
    private readonly Dictionary<int, IReadOnlyCollection<string>> _cache = [];

    public async Task<IReadOnlyCollection<string>> GetAsync(int userId, CancellationToken ct = default)
    {
        if (_cache.TryGetValue(userId, out var cached)) return cached;
        var perms = await db.Users.Where(u => u.Id == userId && u.IsActive)
            .SelectMany(u => u.Role.Permissions.Select(p => p.Permission))
            .ToListAsync(ct);
        return _cache[userId] = perms.ToHashSet();
    }

    public async Task<bool> HasAsync(int userId, string permission, CancellationToken ct = default) =>
        (await GetAsync(userId, ct)).Contains(permission);
}

public sealed class HttpCurrentActor(IHttpContextAccessor http) : ICurrentActor
{
    public int? UserId => http.HttpContext?.User.GetUserId();
    /// <summary>The user's display name ("Fyzik Demo"), falling back to the login name.</summary>
    public string Name => http.HttpContext?.User is { } u
        ? u.FindFirstValue(AppUserClaimsPrincipalFactory.DisplayNameClaim) ?? u.Identity?.Name ?? "system"
        : "system";
}

/// <summary>Adds the display name to the cookie so events can name the actor without a DB lookup.</summary>
public sealed class AppUserClaimsPrincipalFactory(UserManager<User> users, IOptions<IdentityOptions> options)
    : UserClaimsPrincipalFactory<User>(users, options)
{
    public const string DisplayNameClaim = "rtcf:display_name";
    /// <summary>Present while the user has to choose a new password (<see cref="User.MustChangePassword"/>).</summary>
    public const string MustChangePasswordClaim = "rtcf:must_change_password";

    protected override async Task<ClaimsIdentity> GenerateClaimsAsync(User user)
    {
        var identity = await base.GenerateClaimsAsync(user);
        identity.AddClaim(new Claim(DisplayNameClaim, user.DisplayName));
        if (user.MustChangePassword) identity.AddClaim(new Claim(MustChangePasswordClaim, "true"));
        return identity;
    }
}

/// <summary>Czech texts for the password policy errors that reach the UI.</summary>
public sealed class CzechIdentityErrorDescriber : IdentityErrorDescriber
{
    public override IdentityError PasswordTooShort(int length) =>
        new() { Code = nameof(PasswordTooShort), Description = $"Heslo musí mít alespoň {length} znaků." };
    public override IdentityError PasswordRequiresDigit() =>
        new() { Code = nameof(PasswordRequiresDigit), Description = "Heslo musí obsahovat číslici." };
    public override IdentityError PasswordRequiresLower() =>
        new() { Code = nameof(PasswordRequiresLower), Description = "Heslo musí obsahovat malé písmeno." };
    public override IdentityError PasswordRequiresUpper() =>
        new() { Code = nameof(PasswordRequiresUpper), Description = "Heslo musí obsahovat velké písmeno." };
    public override IdentityError PasswordRequiresNonAlphanumeric() =>
        new() { Code = nameof(PasswordRequiresNonAlphanumeric), Description = "Heslo musí obsahovat speciální znak." };
}

/// <summary>
/// Runs on every request with the auth cookie: a user who was deleted, deactivated or got a new security stamp
/// (password change/reset, deactivation) is signed out at once (the API answers 401). A valid session is renewed, so the
/// cookie lives <c>Auth:IdleTimeoutMinutes</c> after the last request, and its claims (display name, forced password
/// change) are rebuilt from the database.
/// </summary>
public static class SessionValidator
{
    public static async Task ValidateAsync(CookieValidatePrincipalContext context)
    {
        var services = context.HttpContext.RequestServices;
        var userId = context.Principal?.GetUserId();
        var db = services.GetRequiredService<AppDbContext>();
        var user = userId is { } id
            ? await db.Users.AsNoTracking().FirstOrDefaultAsync(u => u.Id == id, context.HttpContext.RequestAborted)
            : null;
        var stamp = context.Principal?.FindFirstValue(services.GetRequiredService<IOptions<IdentityOptions>>().Value.ClaimsIdentity.SecurityStampClaimType);

        if (user is null || !user.IsActive || user.SecurityStamp is null || user.SecurityStamp != stamp)
        {
            context.RejectPrincipal();
            await context.HttpContext.SignOutAsync(IdentityConstants.ApplicationScheme);
            return;
        }
        context.ReplacePrincipal(await services.GetRequiredService<IUserClaimsPrincipalFactory<User>>().CreateAsync(user));
        context.ShouldRenew = true;
    }
}

/// <summary>
/// Forced password change: while the signed-in user's <see cref="User.MustChangePassword"/> is set, every API call except
/// "who am I", the password change and logout answers 403 <c>PasswordChangeRequired</c>.
/// </summary>
public static class MustChangePasswordGate
{
    private static readonly string[] Allowed = ["/api/auth/me", "/api/auth/password", "/api/auth/logout", "/api/auth/login"];

    public static IApplicationBuilder UseMustChangePasswordGate(this IApplicationBuilder app) => app.Use(async (ctx, next) =>
    {
        if (ctx.Request.Path.StartsWithSegments("/api")
            && ctx.User.HasClaim(AppUserClaimsPrincipalFactory.MustChangePasswordClaim, "true")
            && !Allowed.Any(a => ctx.Request.Path.Equals(a, StringComparison.OrdinalIgnoreCase)))
        {
            await Results.Problem(statusCode: StatusCodes.Status403Forbidden, title: "Nejdřív si změňte heslo.",
                    extensions: new Dictionary<string, object?> { ["code"] = "PasswordChangeRequired" })
                .ExecuteAsync(ctx);
            return;
        }
        await next();
    });
}
