using System.Security.Claims;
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
        services.AddIdentityCore<User>(o =>
            {
                o.Password.RequireNonAlphanumeric = false;
                o.Password.RequiredLength = 6;
                o.User.RequireUniqueEmail = false;
                o.Lockout.AllowedForNewUsers = true;
                o.Lockout.MaxFailedAccessAttempts = 10;
                o.Lockout.DefaultLockoutTimeSpan = TimeSpan.FromMinutes(5);
            })
            .AddEntityFrameworkStores<AppDbContext>()
            .AddSignInManager();

        services.AddAuthentication(IdentityConstants.ApplicationScheme).AddIdentityCookies();
        services.ConfigureApplicationCookie(o =>
        {
            o.Cookie.Name = "rtcf.auth";
            o.Cookie.SameSite = SameSiteMode.Lax;
            // Secure whenever the request is HTTPS. Behind the TLS proxy that is known from X-Forwarded-Proto
            // (UseForwardedHeaders); plain-HTTP local and demo runs keep working.
            o.Cookie.SecurePolicy = CookieSecurePolicy.SameAsRequest;
            o.ExpireTimeSpan = TimeSpan.FromHours(12);
            o.SlidingExpiration = true;
            // SPA + API: answer 401/403 instead of redirecting to a login page.
            o.Events.OnRedirectToLogin = ctx => { ctx.Response.StatusCode = StatusCodes.Status401Unauthorized; return Task.CompletedTask; };
            o.Events.OnRedirectToAccessDenied = ctx => { ctx.Response.StatusCode = StatusCodes.Status403Forbidden; return Task.CompletedTask; };
        });

        // Cookies survive restarts: keep the Data Protection key ring in a folder (Auth:KeysPath).
        // A relative path is resolved against the app's base directory (/app in Docker, bin/… locally), never the
        // working directory: `dotnet run` uses the project folder, where ./data would be the source ./Data on macOS.
        var dataProtection = services.AddDataProtection().SetApplicationName("RtCareFlow");
        if (!BuildContext.IsOpenApiGeneration)
            dataProtection.PersistKeysToFileSystem(new DirectoryInfo(KeysPath(config)));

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

    protected override async Task<ClaimsIdentity> GenerateClaimsAsync(User user)
    {
        var identity = await base.GenerateClaimsAsync(user);
        identity.AddClaim(new Claim(DisplayNameClaim, user.DisplayName));
        return identity;
    }
}
