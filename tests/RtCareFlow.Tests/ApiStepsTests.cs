using System.Net;
using System.Net.Http.Json;
using RtCareFlow.App.Domain;
using RtCareFlow.App.Events;
using RtCareFlow.App.Features.SeriesFeature;
using RtCareFlow.App.Features.Steps;

namespace RtCareFlow.Tests;

[Collection("api")]
public class ApiStepsTests(ApiFactory app)
{
    private static StepDto Step(SeriesDetailDto s, WorkflowStep step) => s.Steps.First(x => x.Step == step);

    [Fact]
    public async Task Assign_checks_role_writes_event_and_notifies_with_saved_event_id()
    {
        var fyzik = await app.LoginAsync("fyzik");
        var s = await app.CreateSeriesAsync(fyzik);
        var dd = Step(s, WorkflowStep.DataDownload);

        var mismatch = await fyzik.PostAsJsonAsync($"/api/steps/{dd.Id}/assign", new AssignStepRequest(app.Ids.Lekar, null));
        Assert.Equal(HttpStatusCode.Conflict, mismatch.StatusCode);
        Assert.Contains("RoleMismatch", await mismatch.Content.ReadAsStringAsync());

        var assigned = await ApiFactory.Read<SeriesDetailDto>(await fyzik.PostAsJsonAsync($"/api/steps/{dd.Id}/assign", new AssignStepRequest(app.Ids.Physicist2, "převzetí")));
        Assert.Equal("Nová Eva", Step(assigned, WorkflowStep.DataDownload).AssigneeName);

        // Re-assignment is also an event + notice; the same assignee again is a no-op.
        await ApiFactory.Read<SeriesDetailDto>(await fyzik.PostAsJsonAsync($"/api/steps/{dd.Id}/assign", new AssignStepRequest(app.Ids.Fyzik, null)));
        await ApiFactory.Read<SeriesDetailDto>(await fyzik.PostAsJsonAsync($"/api/steps/{dd.Id}/assign", new AssignStepRequest(app.Ids.Fyzik, null)));

        var events = await app.EventsAsync(q => q.Where(e => e.SeriesId == s.Id && e.Type == EventTypes.StepAssigned));
        Assert.Equal(2, events.Count);
        var data = System.Text.Json.JsonDocument.Parse(events[0].Payload).RootElement.GetProperty("data");
        Assert.Equal("Nová Eva", data.GetProperty("assigneeName").GetString());
        Assert.Equal("DataDownload", data.GetProperty("step").GetString());
        Assert.Equal("převzetí", events[0].Reason);
        var notices = app.Notifier.Assigned.Where(n => n.SeriesId == s.Id).ToList();
        Assert.Equal(events.Select(e => e.Id), notices.Select(n => n.EventId));
        Assert.Equal(app.Ids.Physicist2, notices[1].PreviousAssigneeUserId);

        // Pre-assigning a later (Pending) step is allowed: the planner is often known early.
        var planning = Step(s, WorkflowStep.Planning);
        var pre = await ApiFactory.Read<SeriesDetailDto>(await fyzik.PostAsJsonAsync($"/api/steps/{planning.Id}/assign", new AssignStepRequest(app.Ids.Fyzik, null)));
        Assert.Equal(StepStatus.Pending, Step(pre, WorkflowStep.Planning).Status);

        // Done steps cannot be assigned; unknown steps are 404.
        var ct = Step(s, WorkflowStep.CtSimulation);
        Assert.Equal(HttpStatusCode.Conflict, (await fyzik.PostAsJsonAsync($"/api/steps/{ct.Id}/assign", new AssignStepRequest(app.Ids.Fyzik, null))).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await fyzik.PostAsJsonAsync("/api/steps/999999/assign", new AssignStepRequest(null, null))).StatusCode);
    }

    [Fact]
    public async Task Complete_checks_role_and_open_status()
    {
        var fyzik = await app.LoginAsync("fyzik");
        var lekar = await app.LoginAsync("lekar");
        var s = await app.CreateSeriesAsync(fyzik);
        var dd = Step(s, WorkflowStep.DataDownload);
        var contouring = Step(s, WorkflowStep.Contouring);

        Assert.Equal(HttpStatusCode.Forbidden, (await lekar.PostAsJsonAsync($"/api/steps/{dd.Id}/complete", new CompleteStepRequest(null, null))).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict, (await lekar.PostAsJsonAsync($"/api/steps/{contouring.Id}/complete", new CompleteStepRequest(null, null))).StatusCode);

        var done = await ApiFactory.Read<SeriesDetailDto>(await fyzik.PostAsJsonAsync($"/api/steps/{dd.Id}/complete", new CompleteStepRequest(null, null)));
        Assert.Equal(StepStatus.Done, Step(done, WorkflowStep.DataDownload).Status);
        Assert.Equal("Fyzik Demo", Step(done, WorkflowStep.DataDownload).CompletedByName);
        Assert.Equal(WorkflowStep.Contouring, done.CurrentStep);

        var again = await fyzik.PostAsJsonAsync($"/api/steps/{dd.Id}/complete", new CompleteStepRequest(null, null));
        Assert.Equal(HttpStatusCode.Conflict, again.StatusCode);
        Assert.Contains("StepNotOpen", await again.Content.ReadAsStringAsync());

        // Admin holds step.override and may complete the physician's step.
        var admin = await app.LoginAsync("admin");
        var overridden = await ApiFactory.Read<SeriesDetailDto>(await admin.PostAsJsonAsync($"/api/steps/{contouring.Id}/complete", new CompleteStepRequest(null, "lékař nepřítomen")));
        Assert.Equal(WorkflowStep.Planning, overridden.CurrentStep);
    }

    [Fact]
    public async Task Full_flow_with_handover_sets_planned_and_verified_flags()
    {
        var fyzik = await app.LoginAsync("fyzik");
        var lekar = await app.LoginAsync("lekar");
        var s = await app.CreateSeriesAsync(fyzik);

        // Physicist completes DataDownload and hands contouring to the physician.
        var mismatch = await fyzik.PostAsJsonAsync($"/api/steps/{Step(s, WorkflowStep.DataDownload).Id}/complete", new CompleteStepRequest(app.Ids.Fyzik, null));
        Assert.Equal(HttpStatusCode.Conflict, mismatch.StatusCode); // physicist cannot take Contouring
        var afterS = await ApiFactory.Read<SeriesDetailDto>(await fyzik.PostAsJsonAsync($"/api/steps/{Step(s, WorkflowStep.DataDownload).Id}/complete",
            new CompleteStepRequest(app.Ids.Lekar, null)));
        Assert.Equal("Lékař Demo", Step(afterS, WorkflowStep.Contouring).AssigneeName);

        // Physician completes contouring and assigns the planner.
        var afterK = await ApiFactory.Read<SeriesDetailDto>(await lekar.PostAsJsonAsync($"/api/steps/{Step(afterS, WorkflowStep.Contouring).Id}/complete",
            new CompleteStepRequest(app.Ids.Physicist2, null)));
        Assert.Equal(WorkflowStep.Planning, afterK.CurrentStep);
        Assert.Equal("Nová Eva", Step(afterK, WorkflowStep.Planning).AssigneeName);

        var afterP = await ApiFactory.Read<SeriesDetailDto>(await fyzik.PostAsJsonAsync($"/api/steps/{Step(afterK, WorkflowStep.Planning).Id}/complete",
            new CompleteStepRequest(app.Ids.Fyzik, null)));
        Assert.True(afterP.Courses.Single().IsPlanned);
        Assert.Equal(WorkflowStep.Verification, afterP.CurrentStep);
        Assert.Equal("Fyzik Demo", Step(afterP, WorkflowStep.Verification).AssigneeName);

        var afterO = await ApiFactory.Read<SeriesDetailDto>(await fyzik.PostAsJsonAsync($"/api/steps/{Step(afterP, WorkflowStep.Verification).Id}/complete",
            new CompleteStepRequest(null, null)));
        Assert.True(afterO.Courses.Single().IsVerified);
        Assert.Equal(WorkflowStep.RecordAndVerify, afterO.CurrentStep);

        var types = (await app.EventsAsync(q => q.Where(e => e.SeriesId == s.Id))).Select(e => e.Type).ToList();
        Assert.Equal(4, types.Count(t => t == EventTypes.StepCompleted));
        // 3 hand-overs + 2 take-overs: fyzik completes the unassigned DataDownload and Physicist2's Planning (e158f0b).
        Assert.Equal(5, types.Count(t => t == EventTypes.StepAssigned));
        Assert.Equal(2, types.Count(t => t == EventTypes.CourseUpdated)); // isPlanned, isVerified

        var completions = app.Notifier.Completed.Where(n => n.SeriesId == s.Id).ToList();
        Assert.Equal(4, completions.Count);
        Assert.All(completions, c => Assert.True(c.EventId > 0));
        Assert.Equal(WorkflowStep.Contouring, completions[0].NextStep);
        Assert.Equal(app.Ids.Lekar, completions[0].NextAssigneeUserId);

        var history = await ApiFactory.Read<List<EventDto>>(await lekar.GetAsync($"/api/series/{s.Id}/history"));
        Assert.Contains(history, h => h.Summary == "Konturace přiřazena: Lékař Demo");
        Assert.Contains(history, h => h.Summary == "Stažení dat dokončeno, další krok: Konturace");
        Assert.Contains(history, h => h.Summary == "Ověření (QA) (C1.1) dokončeno, další krok: Zadání do R&V (OVS)");
        Assert.True(history.SequenceEqual(history.OrderByDescending(h => h.OccurredAt).ThenByDescending(h => h.Id)));
    }
}
