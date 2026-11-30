using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using RtCareFlow.App.Domain;
using RtCareFlow.App.Events;
using RtCareFlow.App.Features.Patients;
using RtCareFlow.App.Features.SeriesFeature;
using RtCareFlow.App.Features.Steps;

namespace RtCareFlow.Tests;

/// <summary>Optimistic concurrency per record (409 ConcurrencyConflict) and the per-series write serialisation.</summary>
[Collection("api")]
public class ApiConcurrencyTests(ApiFactory app)
{
    private static StepDto Step(SeriesDetailDto s, WorkflowStep step, int? courseId = null) =>
        s.Steps.First(x => x.Step == step && x.CourseId == courseId);

    private static async Task<JsonElement> Problem(HttpResponseMessage res, string code)
    {
        var body = await res.Content.ReadAsStringAsync();
        Assert.True(res.StatusCode == HttpStatusCode.Conflict, $"Expected 409, got {(int)res.StatusCode}: {body}");
        var json = JsonDocument.Parse(body).RootElement.Clone();
        Assert.Equal(code, json.GetProperty("code").GetString());
        return json;
    }

    [Fact]
    public async Task Stale_series_version_is_409_with_who_and_when_even_for_a_no_op_save()
    {
        var fyzik = await app.LoginAsync("fyzik");
        var admin = await app.LoginAsync("admin");
        var s = await app.CreateSeriesAsync(fyzik);

        // Admin saves first (new start date) → fyzik's form still holds the old version.
        var newStart = s.StartDate!.Value.AddDays(7);
        await ApiFactory.Read<SeriesDetailDto>(await admin.PutAsJsonAsync($"/api/series/{s.Id}",
            new UpdateSeriesRequest(s.CtSimulationDate, s.ContouringDate, newStart, s.Note, null, s.Version)));

        // Even a save that would change nothing (the old values, now identical to … nothing new) is compared first.
        var res = await fyzik.PutAsJsonAsync($"/api/series/{s.Id}",
            new UpdateSeriesRequest(s.CtSimulationDate, s.ContouringDate, newStart, s.Note, null, s.Version));
        var problem = await Problem(res, "ConcurrencyConflict");
        Assert.False(string.IsNullOrWhiteSpace(problem.GetProperty("changedBy").GetString()));
        Assert.True(problem.GetProperty("changedAt").GetDateTime() > DateTime.UtcNow.AddMinutes(-5));

        // The version from the fresh read goes through ("Přesto uložit").
        var fresh = await ApiFactory.Read<SeriesDetailDto>(await fyzik.GetAsync($"/api/series/{s.Id}"));
        var saved = await ApiFactory.Read<SeriesDetailDto>(await fyzik.PutAsJsonAsync($"/api/series/{s.Id}",
            new UpdateSeriesRequest(s.CtSimulationDate, s.ContouringDate, s.StartDate, "znovu", null, fresh.Version)));
        Assert.Equal("znovu", saved.Note);
        Assert.NotEqual(fresh.Version, saved.Version);
    }

    [Fact]
    public async Task Missing_or_malformed_version_is_400()
    {
        var fyzik = await app.LoginAsync("fyzik");
        var s = await app.CreateSeriesAsync(fyzik);
        var noVersion = await fyzik.PutAsJsonAsync($"/api/series/{s.Id}", new { s.StartDate, note = "x" });
        Assert.Equal(HttpStatusCode.BadRequest, noVersion.StatusCode);
        var bad = await fyzik.PutAsJsonAsync($"/api/series/{s.Id}", new UpdateSeriesRequest(null, null, null, null, null, "***"));
        Assert.Equal(HttpStatusCode.BadRequest, bad.StatusCode);
    }

    [Fact]
    public async Task A_change_to_another_record_does_not_conflict()
    {
        var fyzik = await app.LoginAsync("fyzik");
        var s = await app.CreateSeriesAsync(fyzik);

        // Petr assigns a step while Jana still has "Upravit termíny" open on the same series.
        var assigned = await ApiFactory.Read<SeriesDetailDto>(await fyzik.PostAsJsonAsync(
            $"/api/steps/{Step(s, WorkflowStep.Contouring).Id}/assign", new AssignStepRequest(app.Ids.Lekar, null)));
        Assert.Equal(s.Version, assigned.Version);                      // the series row itself did not change
        Assert.Equal(s.Courses.Single().Version, assigned.Courses.Single().Version);

        var saved = await ApiFactory.Read<SeriesDetailDto>(await fyzik.PutAsJsonAsync($"/api/series/{s.Id}",
            new UpdateSeriesRequest(s.CtSimulationDate, s.ContouringDate, s.StartDate, "Jana uložila", null, s.Version)));
        Assert.Equal("Jana uložila", saved.Note);
        // …and the course (a sibling row) is still editable with its old version after the series save.
        var c = s.Courses.Single();
        Assert.Equal(c.Version, saved.Courses.Single().Version);
        await ApiFactory.Read<SeriesDetailDto>(await fyzik.PutAsJsonAsync($"/api/courses/{c.Id}",
            new UpdateCourseRequest(c.SiteId, c.TechniqueId, c.MachineId, c.IsPlanned, c.IsVerified, c.IsActive, "poznámka", null, c.Version)));
    }

    [Fact]
    public async Task Stale_course_and_patient_and_archive_versions_conflict()
    {
        var fyzik = await app.LoginAsync("fyzik");
        var admin = await app.LoginAsync("admin");
        var s = await app.CreateSeriesAsync(fyzik);
        var c = s.Courses.Single();

        await ApiFactory.Read<SeriesDetailDto>(await admin.PutAsJsonAsync($"/api/courses/{c.Id}",
            new UpdateCourseRequest(c.SiteId, c.TechniqueId, app.Ids.Machines[1], c.IsPlanned, c.IsVerified, c.IsActive, c.Note, null, c.Version)));
        // The same machine / values again with the stale version: a no-op, but still a conflict.
        await Problem(await fyzik.PutAsJsonAsync($"/api/courses/{c.Id}",
            new UpdateCourseRequest(c.SiteId, c.TechniqueId, app.Ids.Machines[1], c.IsPlanned, c.IsVerified, c.IsActive, c.Note, null, c.Version)), "ConcurrencyConflict");

        var p = s.Patient;
        await ApiFactory.Read<PatientDto>(await admin.PutAsJsonAsync($"/api/patients/{p.Id}", new UpdatePatientRequest("Nové", p.FirstName, null, p.Version)));
        await Problem(await fyzik.PutAsJsonAsync($"/api/patients/{p.Id}", new UpdatePatientRequest("Nové", p.FirstName, null, p.Version)), "ConcurrencyConflict");

        await Problem(await admin.PostAsJsonAsync($"/api/series/{s.Id}/archive", new ArchiveSeriesRequest(false, null, "AAAAAAAAB3k=")), "ConcurrencyConflict");
    }

    [Fact]
    public async Task Parallel_saves_with_one_version_let_one_win_and_the_rest_get_409_never_500()
    {
        var fyzik = await app.LoginAsync("fyzik");
        var s = await app.CreateSeriesAsync(fyzik);
        var gate = new TaskCompletionSource();
        var calls = Enumerable.Range(0, 6).Select(async i =>
        {
            await gate.Task;
            return await fyzik.PutAsJsonAsync($"/api/series/{s.Id}",
                new UpdateSeriesRequest(s.CtSimulationDate, s.ContouringDate, s.StartDate, $"poznámka {i}", null, s.Version));
        }).ToList();
        gate.SetResult();
        var codes = (await Task.WhenAll(calls)).Select(r => r.StatusCode).ToList();
        Assert.Equal(1, codes.Count(c => c == HttpStatusCode.OK));
        Assert.Equal(5, codes.Count(c => c == HttpStatusCode.Conflict));
    }

    [Fact]
    public async Task Parallel_completions_of_the_same_step_complete_it_once()
    {
        var fyzik = await app.LoginAsync("fyzik");
        var s = await app.CreateSeriesAsync(fyzik);
        var download = Step(s, WorkflowStep.DataDownload);
        var before = app.Notifier.Completed.Count(n => n.StepStateId == download.Id);

        var gate = new TaskCompletionSource();
        var calls = Enumerable.Range(0, 8).Select(async _ =>
        {
            await gate.Task;
            return await fyzik.PostAsJsonAsync($"/api/steps/{download.Id}/complete", new CompleteStepRequest(null, null));
        }).ToList();
        gate.SetResult();
        var results = await Task.WhenAll(calls);
        var bodies = await Task.WhenAll(results.Select(r => r.Content.ReadAsStringAsync()));

        Assert.True(results.Count(r => r.StatusCode == HttpStatusCode.OK) == 1,
            string.Join(" | ", results.Select((r, i) => $"{(int)r.StatusCode} {bodies[i][..Math.Min(120, bodies[i].Length)]}")));
        Assert.All(results.Where(r => r.StatusCode != HttpStatusCode.OK), r => Assert.Equal(HttpStatusCode.Conflict, r.StatusCode));
        Assert.Contains(bodies, b => b.Contains("StepNotOpen"));

        var events = await app.EventsAsync(q => q.Where(e => e.EntityType == nameof(WorkflowStepState) && e.EntityId == download.Id && e.Type == EventTypes.StepCompleted));
        Assert.Single(events);
        Assert.Equal(before + 1, app.Notifier.Completed.Count(n => n.StepStateId == download.Id));
    }

    [Fact]
    public async Task Parallel_QA_completions_on_two_courses_still_open_the_next_step()
    {
        var fyzik = await app.LoginAsync("fyzik");
        var lekar = await app.LoginAsync("lekar");
        var s = await app.CreateSeriesAsync(fyzik);                      // IMRT course 1 (requires verification)
        s = await ApiFactory.Read<SeriesDetailDto>(await fyzik.PostAsJsonAsync($"/api/series/{s.Id}/courses",
            new CreateCourseRequest(null, app.Ids.SiteBreast, app.Ids.TechImrt, app.Ids.Machines[1], null)), HttpStatusCode.Created);
        Assert.Equal(2, s.Courses.Count);

        foreach (var (client, step) in new[] { (fyzik, WorkflowStep.DataDownload), (lekar, WorkflowStep.Contouring), (fyzik, WorkflowStep.Planning) })
            s = await ApiFactory.Read<SeriesDetailDto>(await client.PostAsJsonAsync($"/api/steps/{Step(s, step).Id}/complete", new CompleteStepRequest(null, null)));
        var qa = s.Steps.Where(x => x.Step == WorkflowStep.Verification).ToList();
        Assert.Equal(2, qa.Count);
        Assert.All(qa, x => Assert.Equal(StepStatus.Open, x.Status));

        var gate = new TaskCompletionSource();
        var calls = qa.Select(async x =>
        {
            await gate.Task;
            return await fyzik.PostAsJsonAsync($"/api/steps/{x.Id}/complete", new CompleteStepRequest(null, null));
        }).ToList();
        gate.SetResult();
        var results = await Task.WhenAll(calls);
        Assert.All(results, r => Assert.Equal(HttpStatusCode.OK, r.StatusCode));

        var after = await ApiFactory.Read<SeriesDetailDto>(await fyzik.GetAsync($"/api/series/{s.Id}"));
        Assert.All(after.Steps.Where(x => x.Step == WorkflowStep.Verification), x => Assert.Equal(StepStatus.Done, x.Status));
        // Both saw the other one still open before the fix, so the series got stuck here.
        Assert.Equal(StepStatus.Open, Step(after, WorkflowStep.RecordAndVerify).Status);
        Assert.Equal(WorkflowStep.RecordAndVerify, after.CurrentStep);
    }
}
