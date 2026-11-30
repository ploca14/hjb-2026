using System.Net;
using System.Net.Http.Json;
using System.Text.RegularExpressions;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using RtCareFlow.App.Data;
using RtCareFlow.App.Domain;
using RtCareFlow.App.Events;
using RtCareFlow.App.Legacy;

namespace RtCareFlow.Tests;

public sealed partial class PilotMirrorTests
{
    [Fact]
    public async Task Imports_shared_ids_and_applies_a_changed_Access_copy_without_outbox_messages()
    {
        var scripts = LegacyScripts.ResolveFolder(null, AppContext.BaseDirectory)!;
        var pack = Path.Combine(Path.GetDirectoryName(scripts)!, "1. puvodni verze aplikace",
            "Plánování radioterapie hackathon.accdb");
        var modified = Environment.GetEnvironmentVariable("RTCF_PILOT_MODIFIED_ACCESS");
        if (modified is null)
        {
            modified = Path.Combine(Path.GetTempPath(), $"rtcf-pilot-test-{Guid.NewGuid():N}.accdb");
            using var process = System.Diagnostics.Process.Start("bash",
                [Path.Combine(Path.GetDirectoryName(Path.GetDirectoryName(scripts))!, "tests/access/modified-copy.sh"), modified])!;
            await process.WaitForExitAsync();
            Assert.Equal(0, process.ExitCode);
        }
        else
        {
            modified = Path.GetFullPath(modified);
        }

        await using var host = new PilotFactory();
        try
        {
            using var staff = host.CreateClient();
            using var admin = host.CreateClient();
            var login = await staff.PostAsJsonAsync("/api/auth/login", new { userName = "fyzik", password = ApiFactory.Password });
            login.EnsureSuccessStatusCode();
            Assert.DoesNotContain("series.edit", await login.Content.ReadAsStringAsync());
            (await admin.PostAsJsonAsync("/api/auth/login", new { userName = "admin", password = ApiFactory.Password })).EnsureSuccessStatusCode();

            var first = await SyncAsync(host, pack);
            Assert.Equal((119, 100, 4), (first.SeriesRead, first.CoursesRead, first.Issues));
            int eventCount;
            await using (var scope = host.Services.CreateAsyncScope())
            {
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                var ids = await db.Series.Select(s => s.LegacyId!.Value).ToListAsync();
                Assert.Equal(ScriptIds(scripts, "Naplneni sérií.txt"), ids.Order());
                var courseIds = await db.Courses.Select(c => c.LegacyId!.Value).ToListAsync();
                Assert.Equal(99, courseIds.Count);
                Assert.All(ScriptIds(scripts, "Naplneni kurzu.txt"), id => Assert.Contains(id, courseIds));
                Assert.Contains(await db.DataIssues.ToListAsync(), i => i.EntityType == "AccessCourse" && i.EntityId == 47008);
                eventCount = await db.Events.CountAsync();
            }

            var blocked = await staff.PutAsJsonAsync("/api/series/1", new { });
            Assert.Equal(HttpStatusCode.Conflict, blocked.StatusCode);
            Assert.Contains("PilotReadOnly", await blocked.Content.ReadAsStringAsync());
            Assert.Equal(HttpStatusCode.Conflict, (await admin.PostAsJsonAsync("/api/v1/ct-simulations", new { })).StatusCode);
            Assert.Equal(HttpStatusCode.Conflict, (await admin.PostAsync("/api/admin/jobs/deadline-check", null)).StatusCode);
            Assert.Equal(HttpStatusCode.Unauthorized,
                (await admin.PostAsJsonAsync("/api/v1/dashboard/patient-activities", new { appointmentDateTime = DateTime.UtcNow,
                    activityNameENU = "Test", dimPatientID = "test", machineId = "LU1" })).StatusCode);
            Assert.Equal(HttpStatusCode.Forbidden, (await staff.PostAsync("/api/pilot/sync", null)).StatusCode);

            var identical = await SyncAsync(host, pack);
            Assert.Equal((0, 0, 0), (identical.Created, identical.Updated, identical.Deleted));
            await using (var scope = host.Services.CreateAsyncScope())
                Assert.Equal(eventCount, await scope.ServiceProvider.GetRequiredService<AppDbContext>().Events.CountAsync());

            var changed = await SyncAsync(host, modified);
            Assert.Equal(4, changed.Deleted);
            await using (var scope = host.Services.CreateAsyncScope())
            {
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                var updated = await db.Series.SingleAsync(s => s.LegacyId == 38382);
                Assert.Equal(new DateOnly(2026, 12, 11), updated.StartDate);
                Assert.Equal(new DateOnly(2026, 12, 10), updated.RecordAndVerifyDate);
                Assert.True(await db.Patients.AnyAsync(p => p.LegacyId == 38383 && p.IsDeleted));
                Assert.True(await db.Series.AnyAsync(s => s.LegacyId == 38383 && s.IsDeleted));
                Assert.True(await db.Courses.AnyAsync(c => c.LegacyId == 46917 && !c.IsActive));
                Assert.True(await db.Courses.AnyAsync(c => c.LegacyId == 46918 && !c.IsActive));
                Assert.True(await db.Courses.AnyAsync(c => c.LegacyId == 47055 && c.IsActive && c.Number == 1));
                Assert.True(await db.Series.AnyAsync(s => s.LegacyId == 38505 && !s.IsDeleted));
                Assert.Equal(3, await db.PilotSyncRuns.CountAsync());
                Assert.Equal(2, await db.Events.CountAsync(e => e.Type == EventTypes.PilotSynced && e.Actor == LegacyImporter.Actor));
                Assert.Empty(await db.OutboxMessages.ToListAsync());
                Assert.Empty(await db.Notifications.ToListAsync());
            }

            await SyncAsync(host, pack);
            await using (var scope = host.Services.CreateAsyncScope())
            {
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                Assert.True(await db.Series.AnyAsync(s => s.LegacyId == 38383 && !s.IsDeleted));
                Assert.True(await db.Courses.AnyAsync(c => c.LegacyId == 46918 && c.IsActive));
                Assert.True(await db.Courses.AnyAsync(c => c.LegacyId == 47055 && !c.IsActive));
                Assert.Empty(await db.OutboxMessages.ToListAsync());
            }
        }
        finally
        {
            await using var scope = host.Services.CreateAsyncScope();
            await scope.ServiceProvider.GetRequiredService<AppDbContext>().Database.EnsureDeletedAsync();
            if (Environment.GetEnvironmentVariable("RTCF_PILOT_MODIFIED_ACCESS") is null) File.Delete(modified);
        }
    }

    private static async Task<PilotSyncResult> SyncAsync(PilotFactory host, string path)
    {
        await using var scope = host.Services.CreateAsyncScope();
        return await scope.ServiceProvider.GetRequiredService<LegacyImporter>().SyncAccessAsync(path, CancellationToken.None);
    }

    private static int[] ScriptIds(string folder, string name) =>
        InsertId().Matches(File.ReadAllText(Path.Combine(folder, name))).Select(m => int.Parse(m.Groups[1].Value)).Order().ToArray();

    [GeneratedRegex(@"^\s*\((\d+),", RegexOptions.Multiline)]
    private static partial Regex InsertId();

    private sealed class PilotFactory : WebApplicationFactory<Program>
    {
        protected override void ConfigureWebHost(IWebHostBuilder builder)
        {
            var sql = Environment.GetEnvironmentVariable("RTCF_TEST_SQL") ??
                "Server=localhost,1433;User Id=sa;Password=RtCareFlow!2026;TrustServerCertificate=True;Encrypt=False";
            builder.UseEnvironment("Testing");
            builder.UseSetting("ConnectionStrings:Default", $"{sql};Database=RtCareFlow_Pilot_{Guid.NewGuid():N}");
            builder.UseSetting("Seed:DemoPassword", ApiFactory.Password);
            builder.UseSetting("Pilot:Mode", "mirror");
            builder.UseSetting("Pilot:AccessFolder", Path.Combine(Path.GetTempPath(), Guid.NewGuid().ToString("N")));
        }
    }
}
