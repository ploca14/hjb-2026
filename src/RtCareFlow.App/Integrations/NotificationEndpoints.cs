using Microsoft.EntityFrameworkCore;
using RtCareFlow.App.Auth;
using RtCareFlow.App.Data;
using RtCareFlow.App.Domain;
using RtCareFlow.App.Features.Shared;

namespace RtCareFlow.App.Integrations;

/// <summary>
/// In-app notifications of the signed-in user (bell in the app header). Every user sees only their own, so these
/// endpoints need a login but no permission (like /api/auth/me). Reading state is UI state, not an audited change.
/// </summary>
public static class NotificationEndpoints
{
    public static IEndpointRouteBuilder MapNotificationEndpoints(this IEndpointRouteBuilder app)
    {
        var g = app.MapGroup("/api/notifications").WithTags("Notifications").RequireAuthorization();

        g.MapGet("/", async (bool? unreadOnly, int? take, HttpContext http, AppDbContext db, CancellationToken ct) =>
            {
                if (http.User.GetUserId() is not { } userId) return Results.Unauthorized();
                var q = db.Notifications.AsNoTracking().Where(n => n.UserId == userId);
                if (unreadOnly == true) q = q.Where(n => n.ReadAt == null);
                var rows = await q.OrderByDescending(n => n.Id).Take(Math.Clamp(take ?? 30, 1, 200))
                    .Select(n => new NotificationDto(n.Id, n.Type, n.Title, n.Body, n.SeriesId, n.CreatedAt, n.ReadAt))
                    .ToListAsync(ct);
                var unread = await db.Notifications.CountAsync(n => n.UserId == userId && n.ReadAt == null, ct);
                return Results.Ok(new NotificationListDto(unread, rows));
            })
            .Produces<NotificationListDto>().WithStandardErrors();

        g.MapPost("/{id:long}/read", async (long id, HttpContext http, AppDbContext db, IAppClock clock, CancellationToken ct) =>
            {
                if (http.User.GetUserId() is not { } userId) return Results.Unauthorized();
                var n = await db.Notifications.FirstOrDefaultAsync(x => x.Id == id && x.UserId == userId, ct);
                if (n is null) return Results.NotFound();
                if (n.ReadAt is null)
                {
                    n.ReadAt = clock.UtcNow;
                    await db.SaveChangesAsync(ct);
                }
                return Results.Ok(new NotificationDto(n.Id, n.Type, n.Title, n.Body, n.SeriesId, n.CreatedAt, n.ReadAt));
            })
            .Produces<NotificationDto>().WithStandardErrors();

        g.MapPost("/read-all", async (HttpContext http, AppDbContext db, IAppClock clock, CancellationToken ct) =>
            {
                if (http.User.GetUserId() is not { } userId) return Results.Unauthorized();
                var now = clock.UtcNow;
                var count = await db.Notifications.Where(n => n.UserId == userId && n.ReadAt == null)
                    .ExecuteUpdateAsync(u => u.SetProperty(n => n.ReadAt, now), ct);
                return Results.Ok(new MarkReadResultDto(count));
            })
            .Produces<MarkReadResultDto>().WithStandardErrors();

        // The user's delivery choice (bell, e-mail or both). A UI preference, not a domain change: no event.
        g.MapGet("/settings", async (HttpContext http, AppDbContext db, CancellationToken ct) =>
                http.User.GetUserId() is { } userId
                    ? Results.Ok(new NotificationSettingsDto(await db.Users.Where(u => u.Id == userId).Select(u => u.NotificationChannel).FirstAsync(ct)))
                    : Results.Unauthorized())
            .Produces<NotificationSettingsDto>().WithStandardErrors();

        g.MapPut("/settings", async (NotificationSettingsDto req, HttpContext http, AppDbContext db, CancellationToken ct) =>
            {
                var user = await db.Users.FindAsync([http.User.GetUserId()], ct);
                if (user is null) return Results.Unauthorized();
                if (!Enum.IsDefined(req.Channel)) return Results.Problem(statusCode: 400, title: "Neznámý kanál (Both | InApp | Email).");
                user.NotificationChannel = req.Channel;
                await db.SaveChangesAsync(ct);
                return Results.Ok(new NotificationSettingsDto(user.NotificationChannel));
            })
            .Produces<NotificationSettingsDto>().WithStandardErrors();

        return app;
    }
}

/// <param name="Type">"StepHandover" | "DeadlineMissed" | "MachineChanged".</param>
/// <param name="SeriesId">Series the notification is about; the UI links to /series/{id}.</param>
public record NotificationDto(long Id, string Type, string Title, string Body, int? SeriesId, DateTime CreatedAt, DateTime? ReadAt);

/// <param name="UnreadCount">All unread notifications of the user (not only those in Items).</param>
public record NotificationListDto(int UnreadCount, List<NotificationDto> Items);

public record MarkReadResultDto(int Updated);

/// <param name="Channel">Both (default) | InApp (bell only) | Email (e-mail only).</param>
public record NotificationSettingsDto(NotificationChannel Channel);
