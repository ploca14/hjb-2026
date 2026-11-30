using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using RtCareFlow.App.Data;
using RtCareFlow.App.Domain;
using RtCareFlow.App.Features.Shared;
using RtCareFlow.App.Legacy;

namespace RtCareFlow.App.Auth;

internal static class AuthEndpoints
{
    public static void Map(IEndpointRouteBuilder app)
    {
        var auth = app.MapGroup("/api/auth").WithTags("Auth");

        auth.MapPost("/login", async (LoginRequest req, IEnumerable<ILoginProvider> providers, SignInManager<User> signIn,
                AppDbContext db, IPermissionService perms, IAppClock clock, PilotMode pilot, CancellationToken ct) =>
        {
            User? user = null;
            foreach (var provider in providers.Where(p => p.IsEnabled))
            {
                user = await provider.AuthenticateAsync(req.UserName ?? "", req.Password ?? "", ct);
                if (user is not null) break;
            }
            if (user is null) return Results.Problem(statusCode: 401, title: "Neplatné přihlašovací údaje");
            await signIn.SignInAsync(user, isPersistent: true);
            return Results.Ok(await LoadMe(db, perms, clock, pilot, user.Id));
        })
        .AllowAnonymous()
        .WithSummary("Log in (sets the rtcf.auth cookie)")
        .WithDescription("Local accounts (LDAP is not implemented yet).")
        .WithRequestExample(new { userName = "jan.novak", password = "<password>" })
        .WithDescription("today is the app's clinical today (IAppClock, App:Today in config for the demo data); the UI uses it instead of the browser's date.")
        .Produces<MeDto>()
        .ProducesProblem(401);

        auth.MapPost("/logout", async (SignInManager<User> signIn) =>
        {
            await signIn.SignOutAsync();
            return Results.NoContent();
        })
        .AllowAnonymous()
        .Produces(204);

        auth.MapPost("/password", async (ChangePasswordRequest req, HttpContext http, UserAdminService svc, SignInManager<User> signIn,
                AppDbContext db, CancellationToken ct) =>
        {
            if (http.User.GetUserId() is not { } id) return Results.Unauthorized();
            await svc.ChangeOwnPasswordAsync(id, req.CurrentPassword, req.NewPassword, ct);
            // The security stamp changed: sign in again so this browser keeps its session (every other session is gone).
            await signIn.SignInAsync(await db.Users.SingleAsync(u => u.Id == id, ct), isPersistent: true);
            return Results.NoContent();
        })
        .RequireAuthorization()
        .WithSummary("Change my own password (current + new, min. 12 characters)")
        .WithDescription("Clears the forced-change flag. Other sessions of the user are signed out. 400 when the current password is wrong " +
                         "or the new one breaks the policy (never 401: the UI treats 401 as an expired session).")
        .Produces(204).ProducesProblem(400);

        auth.MapGet("/me", async (HttpContext http, AppDbContext db, IPermissionService perms, IAppClock clock, PilotMode pilot) =>
            http.User.GetUserId() is { } id ? Results.Ok(await LoadMe(db, perms, clock, pilot, id)) : Results.Unauthorized())
        .RequireAuthorization()
        .Produces<MeDto>()
        .ProducesProblem(401);

        auth.MapPut("/me/preferences", async (UpdatePreferencesRequest req, HttpContext http, AppDbContext db) =>
        {
            var user = await db.Users.FindAsync(http.User.GetUserId());
            if (user is null) return Results.Unauthorized();
            if (req.PreferredView is not (null or "overview" or "classic" or "kanban"))
                return Results.Problem(statusCode: 400, title: "Neznámé zobrazení (overview | classic | kanban).");
            // A UI preference, not a state change of the domain: no event.
            user.PreferredView = req.PreferredView;
            await db.SaveChangesAsync();
            return Results.NoContent();
        })
        .RequireAuthorization()
        .Produces(204);

        var users = app.MapGroup("/api/users").WithTags("Users").RequirePermission(Permissions.UsersManage);
        users.MapGet("/", (UserAdminService svc, CancellationToken ct) => svc.ListUsersAsync(ct))
            .WithSummary("All people (app users and legacy physicians/physicists without a login)")
            .Produces<List<UserDto>>().WithStandardErrors();
        users.MapPost("/", async (CreateUserRequest req, UserAdminService svc, CancellationToken ct) =>
            {
                var user = await svc.CreateUserAsync(req, ct);
                return Results.Created($"/api/users/{user.Id}", user);
            })
            .WithSummary("Create a user; UserName + Password null → a person without a login")
            .Produces<UserDto>(201).ProducesProblem(409).WithStandardErrors();
        users.MapPut("/{id:int}", (int id, UpdateUserRequest req, UserAdminService svc, CancellationToken ct) => svc.UpdateUserAsync(id, req, ct))
            .WithSummary("Update a user (Password null → unchanged; a set password must be changed by the user at the next login)")
            .Produces<UserDto>().WithStandardErrors();

        var roles = app.MapGroup("/api/roles").WithTags("Roles").RequirePermission(Permissions.RolesManage);
        roles.MapGet("/", (UserAdminService svc, CancellationToken ct) => svc.ListRolesAsync(ct))
            .Produces<List<RoleDto>>().WithStandardErrors();
        roles.MapPost("/", async (SaveRoleRequest req, UserAdminService svc, CancellationToken ct) =>
            {
                var role = await svc.CreateRoleAsync(req, ct);
                return Results.Created($"/api/roles/{role.Id}", role);
            })
            .WithSummary("Create a role with a set of permissions")
            .Produces<RoleDto>(201).ProducesProblem(409).WithStandardErrors();
        roles.MapPut("/{id:int}", (int id, SaveRoleRequest req, UserAdminService svc, CancellationToken ct) => svc.UpdateRoleAsync(id, req, ct))
            .WithSummary("Update a role; the permission list replaces the old one (applies immediately, no re-login)")
            .Produces<RoleDto>().ProducesProblem(409).WithStandardErrors();
        roles.MapDelete("/{id:int}", async (int id, UserAdminService svc, CancellationToken ct) =>
            {
                await svc.DeleteRoleAsync(id, ct);
                return Results.NoContent();
            })
            .WithSummary("Delete a custom role and its permissions")
            .WithDescription("409 SystemRole for a system role; 409 RoleInUse while any user (active or not) has the role " +
                             "or a workflow step is its responsibility. Writes RoleDeleted.")
            .Produces(204).ProducesProblem(409).WithStandardErrors();

        app.MapGet("/api/permissions", () =>
                Permissions.All.Select(p => new PermissionDto(p.Code, p.Group, p.DisplayName)).ToList())
            .WithTags("Roles")
            .RequirePermission(Permissions.RolesManage)
            .Produces<List<PermissionDto>>();
    }

    private static async Task<MeDto> LoadMe(AppDbContext db, IPermissionService perms, IAppClock clock, PilotMode pilot, int userId)
    {
        var u = await db.Users.Include(x => x.Role).SingleAsync(x => x.Id == userId);
        var p = await perms.GetAsync(userId);
        return new MeDto(u.Id, u.UserName ?? "", u.DisplayName, u.FirstName, u.LastName, u.RoleId, u.Role.Name,
            u.Role.DisplayName, p.Where(code => !pilot.IsMirror || !PilotMode.ReadOnlyPermissions.Contains(code)).Order().ToList(), u.PreferredView, clock.Today, u.MustChangePassword);
    }
}
