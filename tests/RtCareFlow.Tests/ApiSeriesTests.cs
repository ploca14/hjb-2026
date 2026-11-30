using System.Net;
using System.Net.Http.Json;
using System.Text;
using RtCareFlow.App.Domain;
using RtCareFlow.App.Events;
using RtCareFlow.App.Features.Lookups;
using RtCareFlow.App.Features.Patients;
using RtCareFlow.App.Features.SeriesFeature;
using RtCareFlow.App.Features.Steps;

namespace RtCareFlow.Tests;

[Collection("api")]
public class ApiSeriesTests(ApiFactory app)
{
    private static readonly DateOnly Today = ApiFactory.Today;

    [Fact]
    public async Task Read_endpoints_are_403_without_series_read()
    {
        var client = await app.NoPermissionClientAsync();
        string[] urls =
        [
            "/api/lookups", "/api/patients", "/api/patients/1", "/api/series", "/api/series/export.csv", "/api/series/1",
            "/api/series/1/history", "/api/statistics?groupBy=Machine",
        ];
        foreach (var url in urls)
            Assert.True((await client.GetAsync(url)).StatusCode == HttpStatusCode.Forbidden, url);
        Assert.Equal(HttpStatusCode.Unauthorized, (await app.CreateClient().GetAsync("/api/series")).StatusCode);
    }

    [Fact]
    public async Task Write_endpoints_are_403_without_their_permission()
    {
        var client = await app.NoPermissionClientAsync();
        Assert.Equal(HttpStatusCode.Forbidden, (await client.PostAsJsonAsync("/api/patients", new CreatePatientRequest("9001011234", "A", "B"))).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await client.PutAsJsonAsync("/api/patients/1", new UpdatePatientRequest("A", "B", null, "v"))).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await client.PostAsJsonAsync("/api/patients/1/series", new CreateSeriesRequest(null, null, null, null, null))).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await client.PutAsJsonAsync("/api/series/1", new UpdateSeriesRequest(null, null, null, null, null, "v"))).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await client.PostAsJsonAsync("/api/series/1/courses", new CreateCourseRequest(null, null, null, null, null))).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await client.PutAsJsonAsync("/api/courses/1", new UpdateCourseRequest(null, null, null, false, false, true, null, null, "v"))).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await client.PostAsJsonAsync("/api/steps/1/assign", new AssignStepRequest(null, null))).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await client.PostAsJsonAsync("/api/steps/1/complete", new CompleteStepRequest(null, null))).StatusCode);

        // The physician has series.edit but not archive.manage.
        var lekar = await app.LoginAsync("lekar");
        Assert.Equal(HttpStatusCode.Forbidden, (await lekar.PostAsJsonAsync("/api/series/1/archive", new ArchiveSeriesRequest(true, null, "v"))).StatusCode);
    }

    [Fact]
    public async Task Lookups_list_assignable_people_and_steps()
    {
        var client = await app.LoginAsync("lekar");
        var lookups = await ApiFactory.Read<LookupsDto>(await client.GetAsync("/api/lookups"));
        Assert.Equal(5, lookups.Machines.Count);
        Assert.Contains(lookups.Techniques, t => t.Name == "IMRT" && t.RequiresVerification && t.PlanningDays == 3);
        Assert.Contains(lookups.Users, u => u.Id == app.Ids.Physician2 && u.ExternalId == "DR900"); // no login, still assignable
        Assert.Contains(lookups.Users, u => u.Id == app.Ids.Fyzik);
        Assert.DoesNotContain(lookups.Users, u => u.Id == app.Ids.Admin);
        Assert.Equal(7, lookups.Steps.Count);
        Assert.Equal(WorkflowStep.CtSimulation, lookups.Steps[0].Step);
    }

    [Fact]
    public async Task Patients_create_search_update_with_events()
    {
        var client = await app.LoginAsync("fyzik");
        var birth = ApiFactory.NewBirthNumber();
        var created = await ApiFactory.Read<PatientDto>(await client.PostAsJsonAsync("/api/patients",
            new CreatePatientRequest(birth[..6] + "/" + birth[6..], "Zelená", "Marta")), HttpStatusCode.Created);
        Assert.Equal(birth, created.BirthNumber);

        var dup = await client.PostAsJsonAsync("/api/patients", new CreatePatientRequest(birth, "X", "Y"));
        Assert.Equal(HttpStatusCode.Conflict, dup.StatusCode);
        Assert.Contains("BirthNumberExists", await dup.Content.ReadAsStringAsync());
        Assert.Equal(HttpStatusCode.BadRequest, (await client.PostAsJsonAsync("/api/patients", new CreatePatientRequest("12ab", "X", "Y"))).StatusCode);

        var found = await ApiFactory.Read<List<PatientDto>>(await client.GetAsync($"/api/patients?search={birth}"));
        Assert.Single(found);

        var updated = await ApiFactory.Read<PatientDto>(await client.PutAsJsonAsync($"/api/patients/{created.Id}",
            new UpdatePatientRequest("Zelená-Nová", "Marta", "Sňatek", created.Version)));
        Assert.Equal("Zelená-Nová", updated.LastName);

        await ApiFactory.Read<SeriesDetailDto>(await client.PostAsJsonAsync($"/api/patients/{created.Id}/series",
            new CreateSeriesRequest(null, Today, null, null, null)), HttpStatusCode.Created);
        var detail = await ApiFactory.Read<PatientDetailDto>(await client.GetAsync($"/api/patients/{created.Id}"));
        Assert.Single(detail.Series);
        Assert.Equal(HttpStatusCode.NotFound, (await client.GetAsync("/api/patients/999999")).StatusCode);

        var events = await app.EventsAsync(q => q.Where(e => e.EntityType == "Patient" && e.EntityId == created.Id));
        Assert.Equal([EventTypes.PatientCreated, EventTypes.PatientUpdated], events.Select(e => e.Type));
        Assert.Equal("Sňatek", events[1].Reason);
    }

    [Fact]
    public async Task Series_create_numbering_detail_and_number_taken()
    {
        var client = await app.LoginAsync("fyzik");
        var s = await app.CreateSeriesAsync(client);
        Assert.Equal("C1", s.Code);
        Assert.Equal(WorkflowStep.DataDownload, s.CurrentStep);
        Assert.Equal(StepStatus.Done, s.Steps.Single(x => x.Step == WorkflowStep.CtSimulation).Status);
        Assert.Equal(StepStatus.Open, s.Steps.Single(x => x.Step == WorkflowStep.DataDownload).Status);
        Assert.Equal("C1.1", s.Courses.Single().Code);
        Assert.Single(s.Steps, x => x.Step == WorkflowStep.Verification && x.CourseCode == "C1.1");
        // Start Thu 24. 9. 2026 → R&V Wed 23. 9.
        Assert.Equal(Today.AddDays(9), s.RecordAndVerifyDate);
        Assert.Equal(10, s.DaysToStart);

        var higher = await ApiFactory.Read<SeriesDetailDto>(await client.PostAsJsonAsync($"/api/patients/{s.Patient.Id}/series",
            new CreateSeriesRequest(3, null, null, null, null)), HttpStatusCode.Created);
        Assert.Equal("C3", higher.Code);
        Assert.Equal(WorkflowStep.CtSimulation, higher.CurrentStep); // no CT date yet
        var taken = await client.PostAsJsonAsync($"/api/patients/{s.Patient.Id}/series", new CreateSeriesRequest(3, null, null, null, null));
        Assert.Equal(HttpStatusCode.Conflict, taken.StatusCode);
        Assert.Contains("NumberTaken", await taken.Content.ReadAsStringAsync());
        Assert.Equal(HttpStatusCode.NotFound, (await client.PostAsJsonAsync("/api/patients/999999/series", new CreateSeriesRequest(null, null, null, null, null))).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await client.GetAsync("/api/series/999999")).StatusCode);

        var events = await app.EventsAsync(q => q.Where(e => e.SeriesId == s.Id));
        Assert.Equal([EventTypes.SeriesCreated, EventTypes.CourseAdded], events.Select(e => e.Type));
    }

    [Fact]
    public async Task Update_series_recalculates_record_and_verify_and_logs_changes()
    {
        var client = await app.LoginAsync("fyzik");
        var s = await app.CreateSeriesAsync(client);
        // New start Tue 29. 9. 2026 → Mon 28. 9. is a holiday → R&V Fri 25. 9.
        var updated = await ApiFactory.Read<SeriesDetailDto>(await client.PutAsJsonAsync($"/api/series/{s.Id}",
            new UpdateSeriesRequest(s.CtSimulationDate, s.ContouringDate, new DateOnly(2026, 9, 29), "Posun", "Pacient požádal", s.Version)));
        Assert.Equal(new DateOnly(2026, 9, 25), updated.RecordAndVerifyDate);
        Assert.Equal(new DateOnly(2026, 9, 25), updated.Steps.Single(x => x.Step == WorkflowStep.RecordAndVerify).DueDate);
        Assert.Equal("Posun", updated.Note);

        var evt = (await app.EventsAsync(q => q.Where(e => e.SeriesId == s.Id && e.Type == EventTypes.SeriesUpdated))).Single();
        Assert.Contains("recordAndVerifyDate", evt.Payload);
        Assert.Equal("Pacient požádal", evt.Reason);

        var history = await ApiFactory.Read<List<EventDto>>(await client.GetAsync($"/api/series/{s.Id}/history"));
        Assert.Equal(EventTypes.SeriesUpdated, history[0].Type);
        Assert.Contains("zahájení 24. 9. 2026 → 29. 9. 2026", history[0].Summary);
        Assert.Contains(history[0].Changes, c => c.Field == "startDate" && c.New == "2026-09-29");
    }

    [Fact]
    public async Task Entering_ct_date_later_completes_the_ct_step()
    {
        var client = await app.LoginAsync("fyzik");
        var patient = await ApiFactory.Read<PatientDto>(await client.PostAsJsonAsync("/api/patients",
            new CreatePatientRequest(ApiFactory.NewBirthNumber(), "Bez", "CT")), HttpStatusCode.Created);
        var s = await ApiFactory.Read<SeriesDetailDto>(await client.PostAsJsonAsync($"/api/patients/{patient.Id}/series",
            new CreateSeriesRequest(null, null, null, null, null)), HttpStatusCode.Created);
        Assert.Equal(WorkflowStep.CtSimulation, s.CurrentStep);
        var updated = await ApiFactory.Read<SeriesDetailDto>(await client.PutAsJsonAsync($"/api/series/{s.Id}",
            new UpdateSeriesRequest(Today, null, null, null, null, s.Version)));
        Assert.Equal(WorkflowStep.DataDownload, updated.CurrentStep);
        Assert.Contains(await app.EventsAsync(q => q.Where(e => e.SeriesId == s.Id)), e => e.Type == EventTypes.StepCompleted);
    }

    [Fact]
    public async Task Archive_and_unarchive_with_events_and_archived_filter()
    {
        var client = await app.LoginAsync("fyzik");
        var s = await app.CreateSeriesAsync(client);
        // AC-WF-08: archiving needs the contouring physician and the planning physicist (see ProductionHardeningTests).
        foreach (var (step, user) in new[] { (WorkflowStep.Contouring, app.Ids.Lekar), (WorkflowStep.Planning, app.Ids.Fyzik) })
            await ApiFactory.Read<SeriesDetailDto>(await client.PostAsJsonAsync(
                $"/api/steps/{s.Steps.First(x => x.Step == step && x.CourseId == null).Id}/assign", new AssignStepRequest(user, null)));
        var archived = await ApiFactory.Read<SeriesDetailDto>(await client.PostAsJsonAsync($"/api/series/{s.Id}/archive", new ArchiveSeriesRequest(true, "Ukončeno", s.Version)));
        Assert.True(archived.IsArchived);

        var search = s.Patient.BirthNumber;
        Assert.Equal(0, (await ApiFactory.Read<SeriesListResponse>(await client.GetAsync($"/api/series?search={search}"))).Total);
        Assert.Equal(1, (await ApiFactory.Read<SeriesListResponse>(await client.GetAsync($"/api/series?filter=Archived&search={search}"))).Total);

        await ApiFactory.Read<SeriesDetailDto>(await client.PostAsJsonAsync($"/api/series/{s.Id}/archive", new ArchiveSeriesRequest(false, null, archived.Version)));
        var types = (await app.EventsAsync(q => q.Where(e => e.SeriesId == s.Id))).Select(e => e.Type).ToList();
        Assert.Contains(EventTypes.SeriesArchived, types);
        Assert.Contains(EventTypes.SeriesUnarchived, types);
    }

    [Fact]
    public async Task Courses_add_update_and_number_taken()
    {
        var client = await app.LoginAsync("lekar");
        var s = await app.CreateSeriesAsync(client);
        var withTwo = await ApiFactory.Read<SeriesDetailDto>(await client.PostAsJsonAsync($"/api/series/{s.Id}/courses",
            new CreateCourseRequest(5, app.Ids.SiteHead, app.Ids.TechConformal, app.Ids.Machines[2], "boost")), HttpStatusCode.Created);
        Assert.Equal(["C1.1", "C1.5"], withTwo.Courses.Select(c => c.Code));
        // 3D-CRT does not require verification → its Verification step is NotApplicable.
        var c5 = withTwo.Courses.Single(c => c.Number == 5);
        Assert.Equal(StepStatus.NotApplicable, withTwo.Steps.Single(x => x.Step == WorkflowStep.Verification && x.CourseId == c5.Id).Status);

        Assert.Equal(HttpStatusCode.Conflict, (await client.PostAsJsonAsync($"/api/series/{s.Id}/courses", new CreateCourseRequest(5, null, null, null, null))).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await client.PostAsJsonAsync($"/api/series/{s.Id}/courses", new CreateCourseRequest(null, 999999, null, null, null))).StatusCode);

        var updated = await ApiFactory.Read<SeriesDetailDto>(await client.PutAsJsonAsync($"/api/courses/{c5.Id}",
            new UpdateCourseRequest(app.Ids.SiteHead, app.Ids.TechImrt, app.Ids.Machines[3], false, false, true, "boost", "Změna techniky", c5.Version)));
        var c5u = updated.Courses.Single(c => c.Id == c5.Id);
        Assert.Equal("IMRT", c5u.TechniqueName);
        Assert.Equal("LU4", c5u.MachineName);
        Assert.Equal(StepStatus.Pending, updated.Steps.Single(x => x.Step == WorkflowStep.Verification && x.CourseId == c5.Id).Status);
        Assert.Equal(HttpStatusCode.NotFound, (await client.PutAsJsonAsync("/api/courses/999999",
            new UpdateCourseRequest(null, null, null, false, false, true, null, null, "v"))).StatusCode);

        var history = await ApiFactory.Read<List<EventDto>>(await client.GetAsync($"/api/series/{s.Id}/history"));
        Assert.Contains(history, h => h.Type == EventTypes.CourseUpdated && h.Summary.Contains("technika 3D-CRT → IMRT"));
        Assert.Contains(history, h => h.Type == EventTypes.CourseAdded && h.Summary == "Přidán kurz C1.5");
    }

    [Fact]
    public async Task Series_list_filters_kpis_highlights_and_paging()
    {
        var fyzik = await app.LoginAsync("fyzik");
        var soon = await app.CreateSeriesAsync(fyzik, start: Today.AddDays(2), machineId: app.Ids.Machines[4]);
        var overdue = await app.CreateSeriesAsync(fyzik, ct: Today.AddDays(-5), contouring: Today.AddDays(-2), start: Today.AddDays(20));
        var noCourse = await app.CreateSeriesAsync(fyzik, withCourse: false);

        async Task<List<int>> Ids(string query) =>
            (await ApiFactory.Read<SeriesListResponse>(await fyzik.GetAsync("/api/series?pageSize=500&" + query))).Items.Select(i => i.Id).ToList();

        var within3 = await Ids("filter=StartingWithin3Days");
        Assert.Contains(soon.Id, within3);
        Assert.DoesNotContain(overdue.Id, within3);

        var overdueIds = await Ids("filter=ContouringOverdue");
        Assert.Contains(overdue.Id, overdueIds);
        Assert.DoesNotContain(soon.Id, overdueIds);

        var incomplete = await Ids("filter=IncompleteRecords");
        Assert.Contains(noCourse.Id, incomplete); // no course (and no planner)

        var lu5 = await Ids($"machineId={app.Ids.Machines[4]}");
        Assert.Contains(soon.Id, lu5);
        Assert.DoesNotContain(overdue.Id, lu5);

        // Mine: assign DataDownload to fyzik.
        var dd = soon.Steps.Single(x => x.Step == WorkflowStep.DataDownload);
        await ApiFactory.Read<SeriesDetailDto>(await fyzik.PostAsJsonAsync($"/api/steps/{dd.Id}/assign", new AssignStepRequest(app.Ids.Fyzik, null)));
        Assert.Contains(soon.Id, await Ids("filter=Mine"));
        Assert.DoesNotContain(overdue.Id, await Ids("filter=Mine"));

        // ReadyForPlanning: DataDownload and Contouring done.
        var admin = await app.LoginAsync("admin"); // step.override
        await ApiFactory.Read<SeriesDetailDto>(await admin.PostAsJsonAsync($"/api/steps/{dd.Id}/complete", new CompleteStepRequest(null, null)));
        var k = soon.Steps.Single(x => x.Step == WorkflowStep.Contouring);
        await ApiFactory.Read<SeriesDetailDto>(await admin.PostAsJsonAsync($"/api/steps/{k.Id}/complete", new CompleteStepRequest(null, null)));
        Assert.Contains(soon.Id, await Ids("filter=ReadyForPlanning"));

        var page = await ApiFactory.Read<SeriesListResponse>(await fyzik.GetAsync($"/api/series?search={overdue.Patient.BirthNumber}"));
        var row = Assert.Single(page.Items);
        Assert.Equal(1, page.Total);
        Assert.False(row.Highlights.MissingContouringDate);
        Assert.True(row.Highlights.MissingPlanner);
        Assert.True(page.Kpis.ContouringOverdue >= 1);
        Assert.True(page.Kpis.StartingWithin3Days >= 1);
        Assert.Equal(["S", "K", "P", "O", "V", "Z"], row.Steps.Select(x => x.ShortCode));
        Assert.Equal(WorkflowStep.DataDownload, row.CurrentStep);
        // CT Wed 9. 9. + 1 working day = Thu 10. 9. < today (Mon 14. 9.) → the open DataDownload step is late.
        Assert.True(row.Steps.Single(x => x.ShortCode == "S").IsLate);
        Assert.True(row.Highlights.HasOverdueStep);
    }

    [Fact]
    public async Task Paging_and_sort()
    {
        var client = await app.LoginAsync("fyzik");
        for (var i = 0; i < 3; i++) await app.CreateSeriesAsync(client, withCourse: false, start: Today.AddDays(30 + i));
        var first = await ApiFactory.Read<SeriesListResponse>(await client.GetAsync("/api/series?pageSize=2&page=1&sort=StartDateDesc"));
        var second = await ApiFactory.Read<SeriesListResponse>(await client.GetAsync("/api/series?pageSize=2&page=2&sort=StartDateDesc"));
        Assert.Equal(2, first.Items.Count);
        Assert.Equal(2, first.PageSize);
        Assert.Empty(first.Items.Select(x => x.Id).Intersect(second.Items.Select(x => x.Id)));
        Assert.True(first.Items[0].StartDate >= first.Items[1].StartDate);
        Assert.Equal(HttpStatusCode.BadRequest, (await client.GetAsync("/api/series?filter=Nonsense")).StatusCode);
    }

    [Fact]
    public async Task Csv_export_has_bom_semicolons_and_czech_headers()
    {
        var client = await app.LoginAsync("fyzik");
        var s = await app.CreateSeriesAsync(client);
        var res = await client.GetAsync($"/api/series/export.csv?search={s.Patient.BirthNumber}");
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        Assert.Equal("text/csv", res.Content.Headers.ContentType?.MediaType);
        var bytes = await res.Content.ReadAsByteArrayAsync();
        Assert.Equal(Encoding.UTF8.GetPreamble(), bytes[..3]);
        var lines = Encoding.UTF8.GetString(bytes[3..]).Split("\r\n", StringSplitOptions.RemoveEmptyEntries);
        Assert.StartsWith("RČ;Příjmení;Jméno;Série;Staženo;Lékař;OVS;Zahájení;Zakreslení;Plánuje;Archiv;Poznámka;Kurz;Lokalita;Technika;Přístroj", lines[0]);
        Assert.Equal(2, lines.Length);
        Assert.StartsWith($"{s.Patient.BirthNumber};Testová;Alena;C1;", lines[1]);
        Assert.Contains(";23.09.2026;24.09.2026;15.09.2026;", lines[1]);
        Assert.EndsWith(";C1.1;Prs;IMRT;LU1;Ne;Ne", lines[1]);
    }

    [Fact]
    public async Task Statistics_group_by_each_dimension()
    {
        var client = await app.LoginAsync("lekar");
        await app.CreateSeriesAsync(client, machineId: app.Ids.Machines[1]);
        foreach (var g in Enum.GetNames<StatisticsGroupBy>())
        {
            var rows = await ApiFactory.Read<List<StatisticsRowDto>>(await client.GetAsync($"/api/statistics?groupBy={g}"));
            Assert.NotEmpty(rows);
            Assert.All(rows, r => Assert.True(r.SeriesCount >= r.ActiveSeriesCount));
        }
        var machines = await ApiFactory.Read<List<StatisticsRowDto>>(await client.GetAsync("/api/statistics?groupBy=Machine"));
        Assert.Contains(machines, r => r.Label == "LU2" && r.CourseCount >= 1);
    }
}
