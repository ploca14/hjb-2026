using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using RtCareFlow.App.Data;
using RtCareFlow.App.Domain;

namespace RtCareFlow.Tests;

/// <summary>Runs only when RTCF_DEV_SIMULATE is set (dev tooling, not part of the normal test run).</summary>
public sealed class DevFactAttribute : FactAttribute
{
    public DevFactAttribute()
    {
        if (string.IsNullOrEmpty(Environment.GetEnvironmentVariable("RTCF_DEV_SIMULATE"))) Skip = "dev tool: set RTCF_DEV_SIMULATE";
    }
}

/// <summary>
/// Temporary stand-in for lane B's step endpoints: assigns steps of a series in a running dev database through
/// IEventLog + IWorkflowNotifier, so the running app's outbox sender delivers to fake ARIA / batch folder (hand-over notifications land in the app).
///
///   RTCF_DEV_DB=RtCareFlow_D RTCF_DEV_SERIES=1 RTCF_DEV_ACTOR=admin \
///   RTCF_DEV_SIMULATE="DataDownload:fyzik,Contouring:lekar" \
///   dotnet test tests/RtCareFlow.Tests --filter IntegrationsDevSimulation
/// </summary>
public class IntegrationsDevSimulation
{
    [DevFact]
    public async Task Assign_steps_in_dev_database()
    {
        var database = Environment.GetEnvironmentVariable("RTCF_DEV_DB") ?? "RtCareFlow_D";
        var seriesId = int.Parse(Environment.GetEnvironmentVariable("RTCF_DEV_SERIES") ?? "1");
        var actorName = Environment.GetEnvironmentVariable("RTCF_DEV_ACTOR") ?? "admin";
        var plan = Environment.GetEnvironmentVariable("RTCF_DEV_SIMULATE")!
            .Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
            .Select(p => p.Split(':')).Select(p => (Step: Enum.Parse<WorkflowStep>(p[0]), UserName: p[1])).ToList();

        var cs = LaneDServices.ConnectionString(database);
        int? actorId;
        await using (var probe = LaneDServices.Build(cs, new TestActor(null, "probe")))
        using (var scope = probe.CreateScope())
        {
            actorId = await scope.ServiceProvider.GetRequiredService<AppDbContext>().Users
                .Where(u => u.UserName == actorName).Select(u => (int?)u.Id).FirstOrDefaultAsync();
        }

        await using var sp = LaneDServices.Build(cs, new TestActor(actorId, actorName));
        foreach (var (step, userName) in plan)
        {
            using var scope = sp.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var userId = await db.Users.Where(u => u.UserName == userName).Select(u => u.Id).SingleAsync();
            await LaneDServices.AssignAsync(scope.ServiceProvider, seriesId, step, userId);
        }
    }
}
