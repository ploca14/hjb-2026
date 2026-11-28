using System.Net;
using System.Net.Http.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using RtCareFlow.App.Data;
using RtCareFlow.App.Domain;
using RtCareFlow.App.Integrations;

namespace RtCareFlow.Tests;

[Collection("api")]
public class ApiNotificationsTests(ApiFactory app)
{
    private async Task<long[]> SeedAsync(int userId, int count, string tag)
    {
        using var scope = app.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var rows = Enumerable.Range(1, count).Select(i => new Notification
        {
            UserId = userId, Type = NotificationTypes.StepHandover, Title = $"Předání {tag} {i}", Body = "Text",
            DedupeKey = $"test:{tag}:{i}", CreatedAt = DateTime.UtcNow,
        }).ToList();
        db.Notifications.AddRange(rows);
        await db.SaveChangesAsync();
        return rows.Select(r => r.Id).ToArray();
    }

    [Fact]
    public async Task User_sees_and_marks_only_own_notifications()
    {
        Assert.Equal(HttpStatusCode.Unauthorized, (await app.CreateClient().GetAsync("/api/notifications")).StatusCode);

        var tag = Guid.NewGuid().ToString("N")[..6];
        var mine = await SeedAsync(app.Ids.Physician2, 3, tag);
        var others = await SeedAsync(app.Ids.Lekar, 1, tag);

        // Physician2 has no login in the fixture, so check the isolation from the "lekar" side.
        var lekar = await app.LoginAsync("lekar");
        var list = await ApiFactory.Read<NotificationListDto>(await lekar.GetAsync("/api/notifications"));
        Assert.Contains(list.Items, n => n.Id == others[0]);
        Assert.DoesNotContain(list.Items, n => mine.Contains(n.Id));
        Assert.True(list.UnreadCount >= 1);

        // Someone else's notification is 404, own one gets ReadAt.
        Assert.Equal(HttpStatusCode.NotFound, (await lekar.PostAsync($"/api/notifications/{mine[0]}/read", null)).StatusCode);
        var read = await ApiFactory.Read<NotificationDto>(await lekar.PostAsync($"/api/notifications/{others[0]}/read", null));
        Assert.NotNull(read.ReadAt);

        var unread = await ApiFactory.Read<NotificationListDto>(await lekar.GetAsync("/api/notifications?unreadOnly=true"));
        Assert.DoesNotContain(unread.Items, n => n.Id == others[0]);

        // Read-all touches only the caller's rows.
        await SeedAsync(app.Ids.Lekar, 2, tag + "b");
        var all = await ApiFactory.Read<MarkReadResultDto>(await lekar.PostAsync("/api/notifications/read-all", null));
        Assert.True(all.Updated >= 2);
        Assert.Equal(0, (await ApiFactory.Read<NotificationListDto>(await lekar.GetAsync("/api/notifications"))).UnreadCount);

        using var scope = app.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        Assert.Equal(3, await db.Notifications.CountAsync(n => mine.Contains(n.Id) && n.ReadAt == null));
    }

    [Fact]
    public async Task Channel_setting_is_saved_per_user_and_validated()
    {
        Assert.Equal(HttpStatusCode.Unauthorized, (await app.CreateClient().GetAsync("/api/notifications/settings")).StatusCode);
        var admin = await app.LoginAsync("admin");
        Assert.Equal(NotificationChannel.Both, (await ApiFactory.Read<NotificationSettingsDto>(await admin.GetAsync("/api/notifications/settings"))).Channel);

        var saved = await ApiFactory.Read<NotificationSettingsDto>(
            await admin.PutAsJsonAsync("/api/notifications/settings", new NotificationSettingsDto(NotificationChannel.Email)));
        Assert.Equal(NotificationChannel.Email, saved.Channel);
        Assert.Equal(NotificationChannel.Email, (await ApiFactory.Read<NotificationSettingsDto>(await admin.GetAsync("/api/notifications/settings"))).Channel);

        var bad = await admin.PutAsync("/api/notifications/settings",
            new StringContent("{\"channel\":\"Pigeon\"}", System.Text.Encoding.UTF8, "application/json"));
        Assert.Equal(HttpStatusCode.BadRequest, bad.StatusCode);

        await admin.PutAsJsonAsync("/api/notifications/settings", new NotificationSettingsDto(NotificationChannel.Both));
    }
}
