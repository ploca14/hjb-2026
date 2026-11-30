using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Options;
using RtCareFlow.App.Data;
using RtCareFlow.App.Domain;
using RtCareFlow.App.Events;
using RtCareFlow.App.Intake;
using RtCareFlow.App.Integrations;
using RtCareFlow.App.Integrations.Aria;

namespace RtCareFlow.Tests;

/// <summary>Intake → confirm → assignment → outbox → delivery, against SQL Server (database RtCareFlow_D_Tests).</summary>
public class IntegrationsSqlTests
{
    private static readonly string Cs = LaneDServices.ConnectionString("RtCareFlow_D_Tests");

    private sealed class FakeAria : IAriaGateway
    {
        public bool Fail { get; set; }
        public List<(string PatientId, string DoctorId, string Comment)> Calls { get; } = [];

        public Task UpdateDoctorAssignedToPatientAsync(string patientId, string doctorId, bool isOncologist, bool isPrimary, string comment, CancellationToken ct = default)
        {
            if (Fail) throw new AriaException("ARIA 503: ARIA Access service is temporarily unavailable (simulated outage).");
            Calls.Add((patientId, doctorId, comment));
            return Task.CompletedTask;
        }

        public Task<IReadOnlyList<AriaAssignedDoctor>> GetDoctorsAssignedToPatientAsync(string patientId, bool isOncologist, CancellationToken ct = default) =>
            Task.FromResult<IReadOnlyList<AriaAssignedDoctor>>([]);
    }

    private sealed class FakeMail : IEmailSender
    {
        public List<EmailMessage> Sent { get; } = [];
        public Task SendAsync(EmailMessage mail, CancellationToken ct = default) { Sent.Add(mail); return Task.CompletedTask; }
    }

    private static async Task<(int Physician, int Physicist, int Boss)> UsersAsync(AppDbContext db)
    {
        var tag = Guid.NewGuid().ToString("N")[..6];
        User Make(string role, string name) => new()
        {
            FirstName = "Test", LastName = name + tag, RoleId = db.Roles.Single(r => r.Name == role).Id, CreatedAt = DateTime.UtcNow,
            ExternalId = role == RoleCodes.Physician ? "DR" + tag : null, SecurityStamp = Guid.NewGuid().ToString(),
        };
        var physician = Make(RoleCodes.Physician, "Lekar");
        var physicist = Make(RoleCodes.MedicalPhysicist, "Fyzik");
        var boss = Make(RoleCodes.Admin, "Admin");
        db.Users.AddRange(physician, physicist, boss);
        await db.SaveChangesAsync();
        return (physician.Id, physicist.Id, boss.Id);
    }

    private static string RandomBirthNumber() => Random.Shared.NextInt64(1_000_000_000, 9_999_999_999).ToString();

    [SqlFact]
    public async Task Without_ARIA_settings_messages_wait_as_Pending_and_other_channels_still_go_out()
    {
        var aria = new FakeAria();
        var mail = new FakeMail();
        await using (var setup = LaneDServices.Build(Cs, new SystemActor("system:test")))
        {
            using var scope = setup.CreateScope();
            await LaneDServices.PrepareAsync(scope.ServiceProvider.GetRequiredService<AppDbContext>());
        }
        await using var sp = LaneDServices.Build(Cs, new TestActor(null, "test-boss"), s =>
        {
            s.AddSingleton<IAriaGateway>(aria);
            s.AddSingleton<IEmailSender>(mail);
            s.AddSingleton(new AriaBatchFileWriter(Options.Create(new AriaOptions { BatchFolder = Path.GetTempPath() })));
            s.Configure<AriaOptions>(o => { o.BaseUrl = ""; o.ApiKey = ""; });
            s.AddScoped<OutboxDispatcher>();
            s.AddScoped<OutboxProcessor>();
        });
        long ariaId, mailId;
        using (var scope = sp.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var now = DateTime.UtcNow;
            var a = new OutboxMessage { Channel = OutboxChannel.AriaApi, MessageType = OutboxMessageTypes.AssignmentNotice, Payload = "{}", Status = OutboxStatus.Pending, CreatedAt = now, NextAttemptAt = now };
            var m = new OutboxMessage { Channel = OutboxChannel.Email, MessageType = OutboxMessageTypes.StepHandover, Status = OutboxStatus.Pending, CreatedAt = now, NextAttemptAt = now,
                Payload = OutboxJson.Serialize(new EmailMessage("x@rtcareflow.local", "X", "RT-CareFlow: test", "body", null, null, null, "k-" + Guid.NewGuid())) };
            db.OutboxMessages.AddRange(a, m);
            await db.SaveChangesAsync();
            (ariaId, mailId) = (a.Id, m.Id);
            await scope.ServiceProvider.GetRequiredService<OutboxProcessor>().ProcessDueAsync(1000);
        }
        using (var scope = sp.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var a = await db.OutboxMessages.AsNoTracking().SingleAsync(x => x.Id == ariaId);
            Assert.Equal(OutboxStatus.Pending, a.Status);
            Assert.Equal(0, a.Attempts);
            Assert.Equal(ChannelAvailability.AriaWaiting, a.LastError);
            Assert.Empty(aria.Calls);
            Assert.Equal(OutboxStatus.Sent, (await db.OutboxMessages.AsNoTracking().SingleAsync(x => x.Id == mailId)).Status);
        }
    }

    [SqlFact]
    public async Task Intake_confirm_then_assignments_reach_aria_batch_file_email_and_bell_with_retries()
    {
        int seriesId, physician, physicist;
        string birthNumber = RandomBirthNumber();
        var ariaFolder = Path.Combine(Path.GetTempPath(), "rtcf-aria-" + Guid.NewGuid().ToString("N"));
        var aria = new FakeAria();
        var mail = new FakeMail();

        // 1. Receive + confirm (as an admin user).
        await using (var setup = LaneDServices.Build(Cs, new SystemActor("system:test")))
        {
            using var scope = setup.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            await LaneDServices.PrepareAsync(db);
            (physician, physicist, _) = await UsersAsync(db);
        }
        await using var sp = LaneDServices.Build(Cs, new TestActor(null, "test-boss"), s =>
        {
            s.AddSingleton<IAriaGateway>(aria);
            s.AddSingleton<IEmailSender>(mail);
            s.AddSingleton(new AriaBatchFileWriter(Options.Create(new AriaOptions { BatchFolder = ariaFolder })));
            s.AddScoped<OutboxDispatcher>();
            s.AddScoped<OutboxProcessor>();
        });
        using (var scope = sp.CreateScope())
        {
            var intake = scope.ServiceProvider.GetRequiredService<IIntakeService>();
            var row = IntakeRules.Validate(new IntakeRow(birthNumber, "Test", "Pacient", "C2.1", "2026-09-17"), out _)!;
            var first = await intake.ReceiveAsync(row, IntakeSource.Api, "ct-sim", "t-1", null);
            var replay = await intake.ReceiveAsync(row, IntakeSource.Api, "ct-sim", "t-2", null);
            Assert.False(first.Replayed);
            Assert.True(replay.Replayed);
            Assert.Equal(first.Record.Id, replay.Record.Id);
            Assert.Equal(IntakeProposal.NewPatientAndSeries, first.Record.Proposal);

            var result = Assert.Single(await intake.ConfirmAsync([first.Record.Id]));
            Assert.Equal(IntakeStatus.Confirmed, result.Status);
            seriesId = result.SeriesId!.Value;

            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var steps = await db.StepStates.Where(s => s.SeriesId == seriesId).ToListAsync();
            Assert.Equal(StepStatus.Done, steps.Single(s => s.Step == WorkflowStep.CtSimulation).Status);
            Assert.Equal(StepStatus.Open, steps.Single(s => s.Step == WorkflowStep.DataDownload).Status);
            Assert.Equal(2, (await db.Series.FindAsync(seriesId))!.Number);

            // Second confirm of a new intake for the same series → Skipped, nothing created.
            var dup = await intake.ReceiveAsync(IntakeRules.Validate(new IntakeRow(birthNumber, "Test", "Pacient", "C2.2", "2026-09-18"), out _)!,
                IntakeSource.Api, "ct-sim", null, null);
            Assert.Equal(IntakeProposal.SeriesExists, dup.Record.Proposal);
            Assert.Equal(IntakeStatus.Skipped, Assert.Single(await intake.ConfirmAsync([dup.Record.Id])).Status);
        }

        // 2. Assign DataDownload (physicist → batch file) and Contouring (physician → ARIA API).
        using (var scope = sp.CreateScope())
        {
            await LaneDServices.AssignAsync(scope.ServiceProvider, seriesId, WorkflowStep.DataDownload, physicist);
            await LaneDServices.AssignAsync(scope.ServiceProvider, seriesId, WorkflowStep.Contouring, physician);
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var outbox = await db.OutboxMessages.Where(m => m.SeriesId == seriesId).OrderBy(m => m.Id).ToListAsync();
            Assert.Equal([OutboxChannel.AriaBatchFile, OutboxChannel.Email, OutboxChannel.AriaApi, OutboxChannel.Email], outbox.Select(m => m.Channel));
            Assert.All(outbox.Where(m => m.Channel == OutboxChannel.Email), m => Assert.DoesNotContain(birthNumber, m.Payload));

            // ...and the same hand-overs in the bell of both assignees, no birth number.
            var notes = await db.Notifications.Where(n => n.SeriesId == seriesId).OrderBy(n => n.Id).ToListAsync();
            Assert.Equal([physicist, physician], notes.Select(n => n.UserId));
            Assert.All(notes, n => Assert.Equal(NotificationTypes.StepHandover, n.Type));
            Assert.All(notes, n => Assert.Null(n.ReadAt));
            Assert.All(notes, n => Assert.DoesNotContain(birthNumber, n.Title + n.Body));
            Assert.Contains("Konturace", notes[1].Title);
        }

        // 3. Deliver with ARIA down → Failed + backoff; then up → Sent.
        aria.Fail = true;
        using (var scope = sp.CreateScope())
        {
            await scope.ServiceProvider.GetRequiredService<OutboxProcessor>().ProcessDueAsync(100);
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var api = await db.OutboxMessages.SingleAsync(m => m.SeriesId == seriesId && m.Channel == OutboxChannel.AriaApi);
            Assert.Equal(OutboxStatus.Failed, api.Status);
            Assert.Equal(1, api.Attempts);
            Assert.Contains("503", api.LastError);
            Assert.True(api.NextAttemptAt > DateTime.UtcNow);
            Assert.True(await db.OutboxMessages.Where(m => m.SeriesId == seriesId && m.Channel != OutboxChannel.AriaApi).AllAsync(m => m.Status == OutboxStatus.Sent));

            api.NextAttemptAt = DateTime.UtcNow.AddSeconds(-1); // skip the wait
            await db.SaveChangesAsync();
        }
        aria.Fail = false;
        using (var scope = sp.CreateScope())
        {
            await scope.ServiceProvider.GetRequiredService<OutboxProcessor>().ProcessDueAsync(100);
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var api = await db.OutboxMessages.SingleAsync(m => m.SeriesId == seriesId && m.Channel == OutboxChannel.AriaApi);
            Assert.Equal(OutboxStatus.Sent, api.Status);
            Assert.NotNull(api.SentAt);
        }

        // The shared test DB may hold older due messages; look only at this series.
        var call = Assert.Single(aria.Calls, c => c.PatientId == birthNumber);
        Assert.Equal(birthNumber, call.PatientId);
        Assert.StartsWith("DR", call.DoctorId);
        Assert.Contains("Contouring C2/C2.1", call.Comment);
        Assert.Single(Directory.GetFiles(ariaFolder, "rtcf-assignment-*.csv"), f => File.ReadAllLines(f)[1].StartsWith($"DataDownload;{birthNumber};"));
        var mine = mail.Sent.Where(m => m.SeriesId == seriesId).ToList();
        Assert.Equal(2, mine.Count);
        Assert.Contains(mine, m => m.Subject.Contains("Konturace") && m.Link == $"http://localhost:5140/series/{seriesId}");
        Directory.Delete(ariaFolder, true);
    }

    [SqlFact]
    public async Task Completion_with_next_assignee_notifies_once_by_bell_and_email_and_deadline_check_dedupes()
    {
        await using var sp = LaneDServices.Build(Cs, new TestActor(null, "test"));
        using var scope = sp.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        await LaneDServices.PrepareAsync(db);
        var (physician, _, _) = await UsersAsync(db);
        var intake = scope.ServiceProvider.GetRequiredService<IIntakeService>();
        var r = await intake.ReceiveAsync(IntakeRules.Validate(new IntakeRow(RandomBirthNumber(), "T", "P", "C1.1", "2026-09-14"), out _)!, IntakeSource.Api, "ct-sim", null, null);
        var seriesId = Assert.Single(await intake.ConfirmAsync([r.Record.Id])).SeriesId!.Value;

        // Completion notice + StepAssigned for the same next step/assignee → one hand-over (bell + e-mail).
        var notifier = scope.ServiceProvider.GetRequiredService<IWorkflowNotifier>();
        var state = await db.StepStates.FirstAsync(s => s.SeriesId == seriesId && s.Step == WorkflowStep.DataDownload);
        await notifier.StepCompletedAsync(new StepCompletionNotice(0, seriesId, state.Id, WorkflowStep.DataDownload, null, WorkflowStep.Contouring, physician, DateTime.UtcNow));
        await db.SaveChangesAsync();
        await LaneDServices.AssignAsync(scope.ServiceProvider, seriesId, WorkflowStep.Contouring, physician);
        Assert.Equal(1, await db.Notifications.CountAsync(n => n.SeriesId == seriesId && n.Type == NotificationTypes.StepHandover));
        Assert.Equal(1, await db.OutboxMessages.CountAsync(m => m.SeriesId == seriesId && m.MessageType == OutboxMessageTypes.StepHandover));

        // DataDownload due 15. 9., App:Today = 21. 9. → late; assign it, run the job twice → one notification + one summary e-mail.
        state.AssigneeUserId = physician;
        await db.SaveChangesAsync();
        var job = scope.ServiceProvider.GetRequiredService<DeadlineCheckJob>();
        await job.RunAsync();
        await job.RunAsync();
        Assert.Equal(1, await db.Notifications.CountAsync(n => n.SeriesId == seriesId && n.Type == NotificationTypes.DeadlineMissed && n.UserId == physician));
        Assert.Equal(1, await SummaryEmailsAsync(db, physician));
    }

    [SqlFact]
    public async Task Csv_folder_accepts_comma_and_semicolon_files()
    {
        var folder = Path.Combine(Path.GetTempPath(), "rtcf-intake-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(folder);
        await using var sp = LaneDServices.Build(Cs, new TestActor(null, "test"), s =>
        {
            s.Configure<IntakeOptions>(o => o.Folder = folder);
            s.AddScoped<IntakeFolderProcessor>();
        });
        using var scope = sp.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        await LaneDServices.PrepareAsync(db);
        var bn = RandomBirthNumber();
        await File.WriteAllTextAsync(Path.Combine(folder, "a-comma.csv"),
            $"PatientId,LastName,FirstName,CourseId,CtSimDate\n{bn},Test,Pacient,C1.1,17.09.2026\n");
        await File.WriteAllTextAsync(Path.Combine(folder, "b-semicolon.csv"),
            $"﻿PatientId;LastName;FirstName;CourseId;CtSimDate\r\n{RandomBirthNumber()};Test;Pacient;C1.1;17.09.2026\r\n");
        await File.WriteAllTextAsync(Path.Combine(folder, "c-tab.csv"),
            $"PatientId\tLastName\tFirstName\tCourseId\tCtSimDate\n{RandomBirthNumber()}\tTest\tPacient\tC1.1\t17.09.2026\n");

        Assert.Equal(3, await scope.ServiceProvider.GetRequiredService<IntakeFolderProcessor>().ScanAsync());

        foreach (var name in new[] { "a-comma.csv", "b-semicolon.csv" })
        {
            var ok = await db.IntakeBatches.AsNoTracking().Where(b => b.FileName == name).OrderByDescending(b => b.Id).FirstAsync();
            Assert.Equal(IntakeBatchStatus.Processed, ok.Status);
            Assert.Equal(1, ok.RowsAccepted);
            Assert.True(await db.IntakeRecords.AnyAsync(r => r.BatchId == ok.Id && r.CourseCode == "C1.1"));
            Assert.True(File.Exists(Path.Combine(folder, "processed", name)));
        }

        var bad = await db.IntakeBatches.AsNoTracking().Where(b => b.FileName == "c-tab.csv").OrderByDescending(b => b.Id).FirstAsync();
        Assert.Equal(IntakeBatchStatus.Failed, bad.Status);
        Assert.Equal(0, bad.RowsAccepted);
        Assert.Contains("oddělovač čárka nebo středník", bad.Error);
        Assert.True(File.Exists(Path.Combine(folder, "failed", "c-tab.csv")));
        Directory.Delete(folder, true);
    }

    private static Task<int> SummaryEmailsAsync(AppDbContext db, int userId)
    {
        var needle = $"\"dedupeKey\":\"daily-summary:{userId}:";
        return db.OutboxMessages.CountAsync(m => m.MessageType == OutboxMessageTypes.DailySummary && m.Payload.Contains(needle));
    }

    [SqlFact]
    public async Task Channel_preference_is_respected_and_late_steps_are_one_summary_email_per_user()
    {
        await using var sp = LaneDServices.Build(Cs, new TestActor(null, "test"));
        using var scope = sp.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        await LaneDServices.PrepareAsync(db);
        var (physician, physicist, _) = await UsersAsync(db);
        (await db.Users.FindAsync(physician))!.NotificationChannel = NotificationChannel.InApp;
        (await db.Users.FindAsync(physicist))!.NotificationChannel = NotificationChannel.Email;
        await db.SaveChangesAsync();

        var intake = scope.ServiceProvider.GetRequiredService<IIntakeService>();
        var seriesIds = new List<int>();
        foreach (var bn in new[] { RandomBirthNumber(), RandomBirthNumber() })
        {
            var r = await intake.ReceiveAsync(IntakeRules.Validate(new IntakeRow(bn, "T", "P", "C1.1", "2026-09-14"), out _)!, IntakeSource.Api, "ct-sim", null, null);
            seriesIds.Add(Assert.Single(await intake.ConfirmAsync([r.Record.Id])).SeriesId!.Value);
        }

        // Hand-overs: bell-only physician gets no e-mail, e-mail-only physicist gets no bell entry.
        await LaneDServices.AssignAsync(scope.ServiceProvider, seriesIds[0], WorkflowStep.Contouring, physician);
        foreach (var id in seriesIds) await LaneDServices.AssignAsync(scope.ServiceProvider, id, WorkflowStep.DataDownload, physicist);
        Assert.Equal(1, await db.Notifications.CountAsync(n => n.UserId == physician && n.Type == NotificationTypes.StepHandover));
        Assert.Equal(0, await db.Notifications.CountAsync(n => n.UserId == physicist));
        var handovers = await db.OutboxMessages.Where(m => seriesIds.Contains(m.SeriesId!.Value) && m.Channel == OutboxChannel.Email).ToListAsync();
        Assert.Equal(2, handovers.Count);
        Assert.All(handovers, m => Assert.Contains($"handover:{m.SeriesId}:DataDownload:{physicist}", m.Payload));

        // Both DataDownloads are late (due 15. 9., today 21. 9.): one summary listing both, no per-step bell entries.
        var result = await scope.ServiceProvider.GetRequiredService<DeadlineCheckJob>().RunAsync();
        Assert.True(result.LateSteps >= 2);
        Assert.Equal(1, await SummaryEmailsAsync(db, physicist));
        Assert.Equal(0, await db.Notifications.CountAsync(n => n.UserId == physicist && n.Type == NotificationTypes.DeadlineMissed));
        var summary = OutboxJson.Deserialize<EmailMessage>((await db.OutboxMessages
            .FirstAsync(m => m.MessageType == OutboxMessageTypes.DailySummary && m.Payload.Contains($"daily-summary:{physicist}:"))).Payload);
        Assert.Contains("(2)", summary.Subject);
        foreach (var id in seriesIds) Assert.Contains($"/series/{id}", summary.Body);
        Assert.Equal(0, await SummaryEmailsAsync(db, physician)); // nothing late for the physician, and bell-only anyway
    }
}
