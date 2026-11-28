using Microsoft.EntityFrameworkCore;
using RtCareFlow.App.Data;
using RtCareFlow.App.Domain;
using RtCareFlow.App.Features.SeriesFeature;

namespace RtCareFlow.App.Features.Lookups;

public sealed class LookupService(AppDbContext db)
{
    public async Task<LookupsDto> GetAsync(CancellationToken ct = default)
    {
        var sites = await db.Sites.AsNoTracking().OrderBy(x => x.Name)
            .Select(x => new LookupItemDto(x.Id, x.Name, x.Note, x.IsActive)).ToListAsync(ct);
        var techniques = await db.Techniques.AsNoTracking().OrderBy(x => x.Name)
            .Select(x => new TechniqueLookupDto(x.Id, x.Name, x.Note, x.PlanningDays, x.RequiresVerification, x.IsActive)).ToListAsync(ct);
        var machines = await db.Machines.AsNoTracking().OrderBy(x => x.Name)
            .Select(x => new LookupItemDto(x.Id, x.Name, x.Note, x.IsActive)).ToListAsync(ct);

        // Assignable = active people whose role is responsible for at least one step (with or without a login).
        var stepRoles = WorkflowSteps.Definitions.Select(d => d.ResponsibleRole).OfType<string>().Distinct().ToList();
        var users = await db.Users.AsNoTracking().Where(u => u.IsActive && stepRoles.Contains(u.Role.Name))
            .OrderBy(u => u.LastName).ThenBy(u => u.FirstName)
            .Select(u => new AssignableUserDto(u.Id, (u.LastName + " " + u.FirstName).Trim(), u.Role.Name, u.Role.DisplayName, u.ExternalId))
            .ToListAsync(ct);

        var steps = await db.StepDefinitions.AsNoTracking().OrderBy(x => x.Order)
            .Select(x => new StepDefinitionDto(x.Step, x.Order, x.DisplayName, x.ShortCode, x.ResponsibleRole, x.Scope, x.IsReportedToAria, x.DeadlineRule))
            .ToListAsync(ct);

        return new LookupsDto(sites, techniques, machines, users, steps);
    }
}
