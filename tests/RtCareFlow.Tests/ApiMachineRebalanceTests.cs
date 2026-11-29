using System.Net;
using System.Net.Http.Json;
using RtCareFlow.App.Dashboard;
using RtCareFlow.App.Events;
using RtCareFlow.App.Features.SeriesFeature;

namespace RtCareFlow.Tests;

[Collection("api")]
public class ApiMachineRebalanceTests(ApiFactory app)
{
    [Fact]
    public async Task Only_one_confirmation_applies_the_reviewed_moves_and_records_them()
    {
        const string group = "LU1 / LU4 / LU5";
        const string applyPath = "/api/dashboard/machines/rebalance-apply";
        using var client = await app.LoginAsync("fyzik");
        using var secondClient = await app.LoginAsync("fyzik");
        var forecast = await ApiFactory.Read<MachineForecastDto>(await client.GetAsync("/api/dashboard/machines/forecast"));
        var machines = Assert.Single(forecast.Groups, g => g.Name == group).Machines;
        var start = forecast.Days.First(day => day > forecast.AsOf &&
            forecast.Cells.Where(c => c.Day == day && machines.Contains(c.Machine)).All(c => c.IsEstimate));

        var fixtures = new List<SeriesDetailDto>();
        for (var i = 0; i < 12; i++) fixtures.Add(await app.CreateSeriesAsync(client, start: start, machineId: app.Ids.Machines[3]));
        var preview = await ApiFactory.Read<MachineRebalanceDto>(await client.GetAsync(
            $"/api/dashboard/machines/rebalance-preview?group={Uri.EscapeDataString(group)}"));
        Assert.NotEmpty(preview.Moves);
        Assert.All(preview.Moves, move => Assert.Contains(fixtures, s => s.Id == move.SeriesId));

        var request = new ApplyMachineRebalanceRequest(group, null, null, preview.Revision);
        using var forbidden = await app.NoPermissionClientAsync();
        Assert.Equal(HttpStatusCode.Forbidden, (await forbidden.PostAsJsonAsync(applyPath, request)).StatusCode);

        var results = await Task.WhenAll(client.PostAsJsonAsync(applyPath, request), secondClient.PostAsJsonAsync(applyPath, request));
        var saved = await ApiFactory.Read<ApplyMachineRebalanceDto>(Assert.Single(results, r => r.StatusCode == HttpStatusCode.OK));
        Assert.Single(results, r => r.StatusCode == HttpStatusCode.Conflict);
        Assert.Equal(preview.Moves.Count, saved.Applied);

        foreach (var move in preview.Moves)
        {
            var series = await ApiFactory.Read<SeriesDetailDto>(await client.GetAsync($"/api/series/{move.SeriesId}"));
            Assert.Equal(start, series.StartDate);
            Assert.Equal(move.ToMachineId, Assert.Single(series.Courses).MachineId);
            var evt = Assert.Single(await app.EventsAsync(q => q.Where(e => e.Type == EventTypes.CourseUpdated && e.EntityId == move.CourseId)));
            var notice = Assert.Single(app.Notifier.MachineChanged, n => n.CourseId == move.CourseId);
            Assert.Equal(evt.Id, notice.EventId);
            Assert.Equal(move.ToMachineId, notice.MachineId);
        }
    }
}
