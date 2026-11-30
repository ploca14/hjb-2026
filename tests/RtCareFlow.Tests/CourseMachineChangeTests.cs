using System.Net.Http.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using RtCareFlow.App.Data;
using RtCareFlow.App.Domain;
using RtCareFlow.App.Events;
using RtCareFlow.App.Features.SeriesFeature;
using RtCareFlow.App.Intake;
using RtCareFlow.App.Integrations;

namespace RtCareFlow.Tests;

/// <summary>PUT /api/courses/{id} hands a machine change to the notifier with the saved CourseUpdated event.</summary>
[Collection("api")]
public class ApiCourseMachineChangeTests(ApiFactory app)
{
    [Fact]
    public async Task Machine_change_reaches_the_notifier_with_the_saved_event_other_edits_do_not()
    {
        var client = await app.LoginAsync("lekar");
        var s = await app.CreateSeriesAsync(client, machineId: app.Ids.Machines[0]);
        var c = Assert.Single(s.Courses);

        var moved = await ApiFactory.Read<SeriesDetailDto>(await client.PutAsJsonAsync($"/api/courses/{c.Id}",
            new UpdateCourseRequest(c.SiteId, c.TechniqueId, app.Ids.Machines[2], c.IsPlanned, c.IsVerified, c.IsActive, c.Note, "Porucha LU1", c.Version)));
        var notice = Assert.Single(app.Notifier.MachineChanged, n => n.CourseId == c.Id);
        var evt = Assert.Single(await app.EventsAsync(q => q.Where(e => e.Type == EventTypes.CourseUpdated && e.EntityId == c.Id)));
        Assert.Equal(evt.Id, notice.EventId);
        Assert.Equal(s.Id, notice.SeriesId);
        Assert.Equal(app.Ids.Machines[0], notice.PreviousMachineId);
        Assert.Equal(app.Ids.Machines[2], notice.MachineId);
        Assert.Equal(app.Ids.Lekar, notice.ChangedByUserId);
        Assert.Equal("Porucha LU1", notice.Reason);

        // Only a note → no notice; the machine cleared → a notice with MachineId null.
        var noted = await ApiFactory.Read<SeriesDetailDto>(await client.PutAsJsonAsync($"/api/courses/{c.Id}",
            new UpdateCourseRequest(c.SiteId, c.TechniqueId, app.Ids.Machines[2], c.IsPlanned, c.IsVerified, c.IsActive, "jen poznámka", null, moved.Courses.Single().Version)));
        Assert.Single(app.Notifier.MachineChanged, n => n.CourseId == c.Id);
        await ApiFactory.Read<SeriesDetailDto>(await client.PutAsJsonAsync($"/api/courses/{c.Id}",
            new UpdateCourseRequest(c.SiteId, c.TechniqueId, null, c.IsPlanned, c.IsVerified, c.IsActive, "jen poznámka", null, noted.Courses.Single().Version)));
        var cleared = app.Notifier.MachineChanged.Where(n => n.CourseId == c.Id).Last();
        Assert.Equal(app.Ids.Machines[2], cleared.PreviousMachineId);
        Assert.Null(cleared.MachineId);
        Assert.Null(cleared.Reason);
    }
}

/// <summary>
/// The real <see cref="WorkflowNotifier"/> behind <see cref="SeriesService.UpdateCourseAsync"/>, against SQL Server
/// (database RtCareFlow_MachineNotify_D): who gets the MachineChanged notification and e-mail, and what they say.
/// </summary>
public class CourseMachineChangeSqlTests
{
    private static readonly string Cs = LaneDServices.ConnectionString("RtCareFlow_MachineNotify_D");

    private sealed record Setup(int SeriesId, int CourseId, string CourseCode, string BirthNumber, int Physicist, int Boss, string BossName,
        int Lu1, int Lu3);

    private static ServiceProvider Services(int? actorId, string actorName) =>
        LaneDServices.Build(Cs, new TestActor(actorId, actorName), s => s.AddScoped<SeriesService>());

    /// <summary>A physicist and an admin, one series from intake whose course is on LU1. The Planning step is untouched.</summary>
    private static async Task<Setup> SetupAsync()
    {
        await using var sp = Services(null, "test");
        using var scope = sp.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        await LaneDServices.PrepareAsync(db);
        var tag = Guid.NewGuid().ToString("N")[..6];
        User Make(string role, string last) => new()
        {
            FirstName = "Jana", LastName = last + tag, RoleId = db.Roles.Single(r => r.Name == role).Id, CreatedAt = DateTime.UtcNow,
            SecurityStamp = Guid.NewGuid().ToString(),
        };
        var physicist = Make(RoleCodes.MedicalPhysicist, "Fyzikova");
        var boss = Make(RoleCodes.Admin, "Vedouci");
        var lu1 = new Machine { Name = "LU1", CreatedAt = DateTime.UtcNow };
        var lu3 = new Machine { Name = "LU3", CreatedAt = DateTime.UtcNow };
        db.AddRange(physicist, boss, lu1, lu3);
        await db.SaveChangesAsync();

        var birthNumber = Random.Shared.NextInt64(1_000_000_000, 9_999_999_999).ToString();
        var intake = scope.ServiceProvider.GetRequiredService<IIntakeService>();
        var r = await intake.ReceiveAsync(IntakeRules.Validate(new IntakeRow(birthNumber, "Pacientova", "Marie", "C2.1", "2026-09-17"), out _)!,
            IntakeSource.Api, "ct-sim", null, null);
        var seriesId = Assert.Single(await intake.ConfirmAsync([r.Record.Id])).SeriesId!.Value;
        var course = await db.Courses.SingleAsync(c => c.SeriesId == seriesId);
        course.MachineId = lu1.Id;
        await db.SaveChangesAsync();
        return new Setup(seriesId, course.Id, "C2.1", birthNumber, physicist.Id, boss.Id, $"Vedouci{tag} Jana", lu1.Id, lu3.Id);
    }

    private static async Task SetPlanningAsync(Setup x, int? assignee, int? completedBy, NotificationChannel channel = NotificationChannel.Both)
    {
        await using var sp = Services(null, "test");
        using var scope = sp.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var planning = await db.StepStates.SingleAsync(s => s.SeriesId == x.SeriesId && s.Step == WorkflowStep.Planning);
        planning.AssigneeUserId = assignee;
        planning.CompletedByUserId = completedBy;
        (await db.Users.FindAsync(x.Physicist))!.NotificationChannel = channel;
        await db.SaveChangesAsync();
    }

    private static async Task MoveAsync(Setup x, int actorId, string actorName, int? machineId, string? reason, string? note = null)
    {
        await using var sp = Services(actorId, actorName);
        using var scope = sp.CreateScope();
        var c = await scope.ServiceProvider.GetRequiredService<AppDbContext>().Courses.AsNoTracking().SingleAsync(c => c.Id == x.CourseId);
        await scope.ServiceProvider.GetRequiredService<SeriesService>().UpdateCourseAsync(x.CourseId,
            new UpdateCourseRequest(c.SiteId, c.TechniqueId, machineId, c.IsPlanned, c.IsVerified, c.IsActive, note ?? c.Note, reason, RtCareFlow.App.Features.Shared.RowVersions.Encode(c.RowVersion)));
    }

    private static async Task<(List<Notification> Notes, List<OutboxMessage> Outbox, List<EventRecord> Events)> StateAsync(Setup x)
    {
        await using var sp = Services(null, "test");
        using var scope = sp.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        return (await db.Notifications.AsNoTracking().Where(n => n.SeriesId == x.SeriesId).OrderBy(n => n.Id).ToListAsync(),
            await db.OutboxMessages.AsNoTracking().Where(m => m.SeriesId == x.SeriesId).OrderBy(m => m.Id).ToListAsync(),
            await db.Events.AsNoTracking().Where(e => e.SeriesId == x.SeriesId && e.Type == EventTypes.CourseUpdated).OrderBy(e => e.Id).ToListAsync());
    }

    [SqlFact]
    public async Task Planning_physicist_gets_bell_and_email_for_a_move_without_patient_data_and_nothing_goes_to_aria()
    {
        var x = await SetupAsync();
        await SetPlanningAsync(x, assignee: x.Physicist, completedBy: null);

        await MoveAsync(x, x.Boss, "vedouci", x.Lu3, "  Porucha LU1  ");
        var (notes, outbox, events) = await StateAsync(x);
        var evt = Assert.Single(events);
        var note = Assert.Single(notes);
        Assert.Equal(x.Physicist, note.UserId);
        Assert.Equal(NotificationTypes.MachineChanged, note.Type);
        Assert.Equal("Změna přístroje – kurz C2.1", note.Title);
        Assert.Equal($"Kurz C2.1 přesunut z LU1 na LU3. Změnil(a) {x.BossName}. Důvod: Porucha LU1", note.Body);
        Assert.Equal(evt.Id, note.EventId);
        Assert.NotNull(note.StepStateId);

        var mail = Assert.Single(outbox);
        Assert.Equal(OutboxChannel.Email, mail.Channel);
        Assert.Equal(OutboxMessageTypes.MachineChanged, mail.MessageType);
        Assert.Equal(evt.Id, mail.EventId);
        var email = OutboxJson.Deserialize<EmailMessage>(mail.Payload);
        Assert.Equal("RT-CareFlow: změna přístroje – kurz C2.1", email.Subject);
        Assert.Contains(note.Body, email.Body);
        Assert.Contains($"http://localhost:5140/series/{x.SeriesId}", email.Body);
        foreach (var text in new[] { note.Title, note.Body, mail.Payload })
        {
            Assert.DoesNotContain(x.BirthNumber, text);
            Assert.DoesNotContain("Pacientova", text);
        }

        // A note-only edit sends nothing; clearing the machine and setting it again do.
        await MoveAsync(x, x.Boss, "vedouci", x.Lu3, null, note: "jen poznámka");
        Assert.Single((await StateAsync(x)).Notes);
        await MoveAsync(x, x.Boss, "vedouci", null, null);
        await MoveAsync(x, x.Boss, "vedouci", x.Lu1, null);
        (notes, outbox, _) = await StateAsync(x);
        Assert.Equal(
            [$"Kurz C2.1 už nemá přístroj (byl LU3). Změnil(a) {x.BossName}.", $"Kurz C2.1 má nově přístroj LU1. Změnil(a) {x.BossName}."],
            notes.Skip(1).Select(n => n.Body));
        Assert.Equal(3, outbox.Count);
        Assert.All(outbox, m => Assert.Equal(OutboxChannel.Email, m.Channel));
    }

    [SqlFact]
    public async Task Nobody_is_told_without_a_planner_or_when_the_planner_moved_it_and_who_completed_planning_is_the_fallback()
    {
        var x = await SetupAsync();

        // No one on Planning (assigned or completed) → nothing, but the change is still logged.
        await MoveAsync(x, x.Boss, "vedouci", x.Lu3, null);
        var (notes, outbox, events) = await StateAsync(x);
        Assert.Empty(notes);
        Assert.Empty(outbox);
        Assert.Single(events);

        // The planner moves it themselves → nothing.
        await SetPlanningAsync(x, assignee: x.Physicist, completedBy: null);
        await MoveAsync(x, x.Physicist, "fyzikova", x.Lu1, null);
        Assert.Empty((await StateAsync(x)).Notes);

        // Planning completed without an assignee → whoever completed it; bell only, as their channel says.
        await SetPlanningAsync(x, assignee: null, completedBy: x.Physicist, NotificationChannel.InApp);
        await MoveAsync(x, x.Boss, "vedouci", x.Lu3, "Volná kapacita");
        (notes, outbox, _) = await StateAsync(x);
        var note = Assert.Single(notes);
        Assert.Equal(x.Physicist, note.UserId);
        Assert.EndsWith("Důvod: Volná kapacita", note.Body);
        Assert.Empty(outbox);
    }
}
