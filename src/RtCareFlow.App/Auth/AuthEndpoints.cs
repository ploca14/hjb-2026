using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using RtCareFlow.App.Data;
using RtCareFlow.App.Domain;
using RtCareFlow.App.Features.Shared;

namespace RtCareFlow.App.Auth;

internal static class AuthEndpoints
{
    public static void Map(IEndpointRouteBuilder app)
    {
        var auth = app.MapGroup("/api/auth").WithTags("Auth");

        auth.MapPost("/login", async (LoginRequest req, SignInManager<User> signIn, AppDbContext db, IPermissionService perms) =>
        {
            var user = await db.Users.FirstOrDefaultAsync(u => u.UserName == req.UserName && u.IsActive);
            if (user is null) return Results.Problem(statusCode: 401, title: "Neplatné přihlašovací údaje");
            var result = await signIn.PasswordSignInAsync(user, req.Password, isPersistent: true, lockoutOnFailure: false);
            if (!result.Succeeded) return Results.Problem(statusCode: 401, title: "Neplatné přihlašovací údaje");
            return Results.Ok(await LoadMe(db, perms, user.Id));
        })
        .AllowAnonymous()
        .Produces<MeDto>()
        .ProducesProblem(401);

        auth.MapPost("/logout", async (SignInManager<User> signIn) =>
        {
            await signIn.SignOutAsync();
            return Results.NoContent();
        })
        .AllowAnonymous()
        .Produces(204);

        auth.MapGet("/me", async (HttpContext http, AppDbContext db, IPermissionService perms) =>
            http.User.GetUserId() is { } id ? Results.Ok(await LoadMe(db, perms, id)) : Results.Unauthorized())
        .RequireAuthorization()
        .Produces<MeDto>()
        .ProducesProblem(401);

        auth.MapPut("/me/preferences", async (UpdatePreferencesRequest req, HttpContext http, AppDbContext db) =>
        {
            var user = await db.Users.FindAsync(http.User.GetUserId());
            if (user is null) return Results.Unauthorized();
            user.PreferredView = req.PreferredView;
            await db.SaveChangesAsync();
            return Results.NoContent();
        })
        .RequireAuthorization()
        .Produces(204);

        var users = app.MapGroup("/api/users").WithTags("Users").RequirePermission(Permissions.UsersManage);
        users.MapGet("/", () => Stub.NotImplemented("B")).Produces<List<UserDto>>().WithStandardErrors();
        users.MapPost("/", (CreateUserRequest req) => Stub.NotImplemented("B")).Produces<UserDto>(201).WithStandardErrors();
        users.MapPut("/{id:int}", (int id, UpdateUserRequest req) => Stub.NotImplemented("B")).Produces<UserDto>().WithStandardErrors();

        var roles = app.MapGroup("/api/roles").WithTags("Roles").RequirePermission(Permissions.RolesManage);
        roles.MapGet("/", () => Stub.NotImplemented("B")).Produces<List<RoleDto>>().WithStandardErrors();
        roles.MapPost("/", (SaveRoleRequest req) => Stub.NotImplemented("B")).Produces<RoleDto>(201).WithStandardErrors();
        roles.MapPut("/{id:int}", (int id, SaveRoleRequest req) => Stub.NotImplemented("B")).Produces<RoleDto>().WithStandardErrors();

        app.MapGet("/api/permissions", () =>
                Permissions.All.Select(p => new PermissionDto(p.Code, p.Group, p.DisplayName)).ToList())
            .WithTags("Roles")
            .RequirePermission(Permissions.RolesManage)
            .Produces<List<PermissionDto>>();
    }

    private static async Task<MeDto> LoadMe(AppDbContext db, IPermissionService perms, int userId)
    {
        var u = await db.Users.Include(x => x.Role).SingleAsync(x => x.Id == userId);
        var p = await perms.GetAsync(userId);
        return new MeDto(u.Id, u.UserName ?? "", u.DisplayName, u.FirstName, u.LastName, u.RoleId, u.Role.Name,
            u.Role.DisplayName, p.Order().ToList(), u.PreferredView);
    }
}
