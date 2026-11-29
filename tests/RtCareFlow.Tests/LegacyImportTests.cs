using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using RtCareFlow.App.Data;
using RtCareFlow.App.Domain;
using RtCareFlow.App.Events;
using RtCareFlow.App.Legacy;

namespace RtCareFlow.Tests;

/// <summary>The import of the pack's legacy data into a fresh database (expected counts from the challenge spec).</summary>
[Collection(DataDatabaseCollection.Name)]
public class LegacyImportTests(DataTestDatabase database)
{
    [Fact]
    public async Task Loads_all_series_courses_and_people()
    {
        if (!database.HasPack) return; // the pack is gitignored; link 07-rt-careflow to run this test
        await using var scope = database.Scope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();

        Assert.Equal(116, await db.Patients.CountAsync(p => p.LegacyId != null));
        Assert.Equal(116, await db.Series.CountAsync(s => s.LegacyId != null));
        Assert.Equal(96, await db.Courses.CountAsync(c => c.LegacyId != null));
        Assert.Equal(41, await db.Users.CountAsync(u => u.LegacyKey!.StartsWith("Lekar:")));
        Assert.Equal(29, await db.Users.CountAsync(u => u.LegacyKey!.StartsWith("Fyzik:")));
        Assert.Equal(116 * 6 + 96, await db.StepStates.CountAsync(s => s.Series.LegacyId != null));
    }

    [Fact]
    public async Task Seeds_twelve_unplanned_LU4_courses_for_the_forecast_demo()
    {
        if (!database.HasPack) return;
        await using var scope = database.Scope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();

        var courses = await db.Courses.Where(c => c.Series.Patient.BirthNumber.StartsWith("99999912"))
            .Include(c => c.Machine).Include(c => c.Technique).Include(c => c.Series)
            .ToListAsync();

        Assert.Equal(12, courses.Select(c => c.Series.PatientId).Distinct().Count());
        Assert.Equal(12, courses.Count);
        Assert.All(courses, course =>
        {
            Assert.Equal("LU4", course.Machine!.Name);
            Assert.Equal("IMRT", course.Technique!.Name);
            Assert.Equal(new DateOnly(2026, 12, 7), course.Series.StartDate);
            Assert.True(course.IsActive);
            Assert.False(course.IsPlanned);
            Assert.False(course.IsVerified);
        });
    }

    [Fact]
    public async Task Writes_the_expected_data_issues_and_observations()
    {
        if (!database.HasPack) return;
        await using var scope = database.Scope();
        var report = await scope.ServiceProvider.GetRequiredService<IDataIssueService>().LastReportAsync();

        Assert.NotNull(report);
        Assert.True(report.Succeeded);
        var issues = report.IssuesByRule.ToDictionary(r => r.Rule, r => r.Count);
        Assert.Equal(4, issues[DataIssueRules.DuplicateCourseNumber]);
        Assert.Equal(1, issues[DataIssueRules.CourseSeriesMismatch]);
        Assert.Equal(0, issues[DataIssueRules.DuplicateSeriesNumber]);
        Assert.Equal(0, issues[DataIssueRules.UnparsableCode]);
        Assert.Equal(0, issues[DataIssueRules.MissingReference]);

        var observations = report.Observations.ToDictionary(r => r.Rule, r => r.Count);
        Assert.Equal(12, observations[Observations.SeriesStartingAboveOne]);
        Assert.Equal(26, observations[Observations.SeriesWithoutCourse]);
        Assert.Equal(31, observations[Observations.StartDateWithoutContouringDate]);

        Assert.All(report.Tables, t => Assert.Equal(t.RowsRead, t.Table == "WorkflowStepStates" ? t.RowsRead : t.RowsWritten));
    }

    [Fact]
    public async Task Rule_breaking_rows_are_flagged_and_keep_their_access_code()
    {
        if (!database.HasPack) return;
        await using var scope = database.Scope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();

        var mismatch = await db.Courses.Include(c => c.Series).SingleAsync(c => c.LegacyCode == "C2.1" && c.Series.LegacyCode == "C1");
        Assert.Equal(1, mismatch.Number);
        // (Another test resolves this issue, so check the issue row rather than the flag.)
        Assert.True(await db.DataIssues.AnyAsync(i => i.Rule == DataIssueRules.CourseSeriesMismatch && i.EntityType == "Course" && i.EntityId == mismatch.Id));

        // Each duplicate pair loads: one row inside the filtered unique index, one flagged outside it.
        var flaggedDuplicates = await db.DataIssues.Where(i => i.Rule == DataIssueRules.DuplicateCourseNumber).Select(i => i.EntityId).ToListAsync();
        foreach (var courseId in flaggedDuplicates)
        {
            var course = await db.Courses.SingleAsync(c => c.Id == courseId);
            Assert.True(course.HasOpenDataIssue);
            Assert.True(await db.Courses.AnyAsync(c => c.SeriesId == course.SeriesId && c.Number == course.Number && !c.HasOpenDataIssue));
        }
    }

    [Fact]
    public async Task Demo_users_take_over_legacy_people_and_have_open_work()
    {
        if (!database.HasPack) return;
        await using var scope = database.Scope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();

        var fyzik = await db.Users.SingleAsync(u => u.UserName == "fyzik");
        var lekar = await db.Users.SingleAsync(u => u.UserName == "lekar");
        Assert.Equal("Fyzik:16", fyzik.LegacyKey);
        Assert.Equal("PH016", fyzik.ExternalId);
        Assert.Equal("Lekar:16", lekar.LegacyKey);
        Assert.Equal("DR016", lekar.ExternalId);

        Assert.True(await db.StepStates.AnyAsync(s => s.AssigneeUserId == fyzik.Id && s.Step == WorkflowStep.Planning && s.Status == StepStatus.Open));
        Assert.True(await db.StepStates.AnyAsync(s => s.AssigneeUserId == lekar.Id && s.Step == WorkflowStep.Contouring && s.Status == StepStatus.Open));
    }

    [Fact]
    public async Task Active_truebeams_get_their_aria_id_and_the_backfill_never_overrides_an_admin()
    {
        if (!database.HasPack) return;
        await using var scope = database.Scope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var time = scope.ServiceProvider.GetRequiredService<TimeProvider>();

        // The import: the ids of PatientActivity.csv on the active TrueBeams, none on the inactive Clinac "LU2" or elsewhere.
        var withId = await db.Machines.AsNoTracking().Where(m => m.ExternalId != null).OrderBy(m => m.Name).ToListAsync();
        Assert.Equal(["TrueBeam_LU1", "TrueBeam_LU2", "TrueBeam_LU3", "TrueBeam_LU4", "TrueBeam_LU5"], withId.Select(m => m.ExternalId));
        Assert.All(withId, m => Assert.True(m.IsActive && m.Note == "TrueBeam" && m.ExternalId == "TrueBeam_" + m.Name));
        Assert.Null((await db.Machines.SingleAsync(m => m.Name == "LU2" && !m.IsActive)).ExternalId);
        Assert.False(await db.Sites.AnyAsync(s => s.ExternalId != null));
        Assert.False(await db.Techniques.AnyAsync(t => t.ExternalId != null));
        Assert.Equal(0, await MachineExternalIds.BackfillAsync(db, time));

        // A database imported before the ids existed: LU1 and LU3 without one; LU3 was then edited by an admin.
        var lu1 = await db.Machines.SingleAsync(m => m.ExternalId == "TrueBeam_LU1");
        var lu3 = await db.Machines.SingleAsync(m => m.ExternalId == "TrueBeam_LU3");
        lu1.ExternalId = null;
        lu3.ExternalId = null;
        db.Events.Add(new EventRecord { OccurredAt = DateTime.UtcNow, Actor = "admin", Type = EventTypes.LookupUpdated, EntityType = nameof(Machine), EntityId = lu3.Id, Payload = "{}" });
        await db.SaveChangesAsync();
        try
        {
            Assert.Equal(1, await MachineExternalIds.BackfillAsync(db, time));
            Assert.Equal("TrueBeam_LU1", (await db.Machines.AsNoTracking().SingleAsync(m => m.Id == lu1.Id)).ExternalId);
            Assert.Null((await db.Machines.AsNoTracking().SingleAsync(m => m.Id == lu3.Id)).ExternalId);
            var evt = await db.Events.SingleAsync(e => e.EntityType == nameof(Machine) && e.EntityId == lu1.Id);
            Assert.Equal((EventTypes.LookupUpdated, LegacyImporter.Actor), (evt.Type, evt.Actor));
            Assert.Contains("TrueBeam_LU1", evt.Payload);

            // Filled once: if an admin clears it afterwards, it stays cleared.
            lu1.ExternalId = null;
            await db.SaveChangesAsync();
            Assert.Equal(0, await MachineExternalIds.BackfillAsync(db, time));
            Assert.Null((await db.Machines.AsNoTracking().SingleAsync(m => m.Id == lu1.Id)).ExternalId);
        }
        finally
        {
            await db.Machines.Where(m => m.Id == lu1.Id).ExecuteUpdateAsync(s => s.SetProperty(m => m.ExternalId, "TrueBeam_LU1"));
            await db.Machines.Where(m => m.Id == lu3.Id).ExecuteUpdateAsync(s => s.SetProperty(m => m.ExternalId, "TrueBeam_LU3"));
        }
    }

    [Fact]
    public async Task Step_states_follow_the_access_columns()
    {
        if (!database.HasPack) return;
        await using var scope = database.Scope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var active = db.StepStates.Where(s => s.Series.LegacyId != null && !s.Series.IsArchived && !s.Series.IsDeleted);

        // Every pack series has "Staženo" filled → data download done.
        Assert.False(await active.AnyAsync(s => s.Step == WorkflowStep.DataDownload && s.Status != StepStatus.Done));
        // Exactly one Open level per series: either Contouring or Planning for the active pack data.
        var openPerSeries = await active.Where(s => s.Status == StepStatus.Open && s.CourseId == null)
            .GroupBy(s => s.SeriesId).Select(g => g.Count()).ToListAsync();
        Assert.All(openPerSeries, n => Assert.Equal(1, n));
        // Every series has a R&V date when it has a start date.
        Assert.False(await db.Series.AnyAsync(s => s.LegacyId != null && s.StartDate != null && s.RecordAndVerifyDate == null));
    }

    [Fact]
    public async Task Demo_names_replace_the_anonymised_surnames_once_and_keep_app_edits()
    {
        if (!database.HasPack) return;
        await using var scope = database.Scope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var time = scope.ServiceProvider.GetRequiredService<TimeProvider>();
        // Startup already laid the Czech names over the import.
        Assert.Equal("Čermák", (await db.Patients.SingleAsync(p => p.BirthNumber == "1301112203")).LastName);
        Assert.False(await db.Users.AnyAsync(u => u.LastName.EndsWith("-anonym")));
        // A fresh database gets them inside the import, without rename events.
        Assert.False(await db.Events.AnyAsync(e => e.Type == EventTypes.PatientUpdated || e.Type == EventTypes.UserUpdated));

        // A name back at the pack's original is replaced; a name edited in the app is kept.
        var original = await db.Patients.SingleAsync(p => p.BirthNumber == "1301112203");
        original.LastName = "Kowalski";
        var edited = await db.Patients.SingleAsync(p => p.BirthNumber == "7507191094");
        edited.LastName = "Upraveno v aplikaci";
        await db.SaveChangesAsync();

        Assert.Equal(1, await DemoNames.ApplyAsync(db, time));
        Assert.Equal("Čermák", original.LastName);
        Assert.Equal("Upraveno v aplikaci", edited.LastName);
        Assert.Equal(0, await DemoNames.ApplyAsync(db, time));
    }

    [Fact]
    public async Task Import_runs_only_once()
    {
        if (!database.HasPack) return;
        await using var scope = database.Scope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        await scope.ServiceProvider.GetRequiredService<ILegacyImporter>().ImportIfEmptyAsync();

        Assert.Equal(116, await db.Series.CountAsync(s => s.LegacyId != null));
        Assert.Equal(1, await db.LegacyImportRuns.CountAsync());
    }

    [Fact]
    public async Task Resolving_a_duplicate_that_still_collides_is_refused_but_a_mismatch_resolves()
    {
        if (!database.HasPack) return;
        await using var scope = database.Scope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var service = scope.ServiceProvider.GetRequiredService<IDataIssueService>();

        var duplicate = await db.DataIssues.FirstAsync(i => i.Rule == DataIssueRules.DuplicateCourseNumber);
        var ex = await Assert.ThrowsAsync<DomainException>(() => service.ResolveAsync(duplicate.Id, "test"));
        Assert.Equal("StillCollides", ex.Code);

        var mismatch = await db.DataIssues.SingleAsync(i => i.Rule == DataIssueRules.CourseSeriesMismatch);
        var resolved = await service.ResolveAsync(mismatch.Id, "patří k C1");
        Assert.Equal(DataIssueStatus.Resolved, resolved.Status);
        Assert.Contains("(Access: C2.1)", resolved.EntityLabel);
        Assert.False((await db.Courses.AsNoTracking().SingleAsync(c => c.Id == mismatch.EntityId)).HasOpenDataIssue);
        Assert.True(await db.Events.AnyAsync(e => e.Type == EventTypes.DataIssueResolved && e.EntityId == mismatch.Id));
    }

    [Fact]
    public async Task Migrated_series_have_a_history_entry()
    {
        if (!database.HasPack) return;
        await using var scope = database.Scope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var seriesId = await db.Series.Where(s => s.LegacyId != null).Select(s => s.Id).FirstAsync();

        var history = await scope.ServiceProvider.GetRequiredService<IHistoryQueries>().ForSeriesAsync(seriesId);
        var entry = Assert.Single(history);
        Assert.Equal(EventTypes.SeriesCreated, entry.Type);
        Assert.Equal(LegacyImporter.Actor, entry.Actor);
        Assert.Contains("převzata z Accessu", entry.Summary);
    }
}
