using Microsoft.EntityFrameworkCore;
using RtCareFlow.App.Data;
using RtCareFlow.App.Domain;
using RtCareFlow.App.Events;
using RtCareFlow.App.Features.Shared;

namespace RtCareFlow.App.Features.Lookups;

/// <summary>
/// Správa → Číselníky: sites, techniques and machines. Rows are never deleted (courses reference them); they are
/// deactivated instead, which hides them from the forms. Every change writes LookupCreated / LookupUpdated.
/// </summary>
public sealed class LookupAdminService(AppDbContext db, IEventLog events, IAppClock clock)
{
    public const int MaxPlanningDays = 30;

    // ---- sites ----

    public async Task<List<LookupAdminItemDto>> ListSitesAsync(CancellationToken ct = default)
    {
        var used = await db.Courses.Where(c => c.SiteId != null).GroupBy(c => c.SiteId!.Value)
            .Select(g => new { g.Key, Count = g.Count() }).ToDictionaryAsync(x => x.Key, x => x.Count, ct);
        return (await db.Sites.AsNoTracking().OrderByDescending(x => x.IsActive).ThenBy(x => x.Name).ToListAsync(ct))
            .Select(x => new LookupAdminItemDto(x.Id, x.Name, x.Note, x.ExternalId, x.IsActive, used.GetValueOrDefault(x.Id))).ToList();
    }

    public async Task<LookupAdminItemDto> CreateSiteAsync(SaveLookupItemRequest req, CancellationToken ct = default)
    {
        var (name, note, externalId) = Clean(req.Name, req.Note, req.ExternalId);
        if (req.IsActive) await RequireFreeNameAsync(db.Sites.Where(x => x.IsActive && x.Name == name), "Aktivní lokalita", name, ct);
        var site = new Site { Name = name, Note = note, ExternalId = externalId, IsActive = req.IsActive, CreatedAt = clock.UtcNow };
        await CreateAsync(db.Sites, site, () => site.Id, nameof(Site), Fields(site.Name, site.Note, site.ExternalId, site.IsActive), ct);
        return await GetSiteAsync(site.Id, ct);
    }

    public async Task<LookupAdminItemDto> UpdateSiteAsync(int id, SaveLookupItemRequest req, CancellationToken ct = default)
    {
        var site = await db.Sites.FirstOrDefaultAsync(x => x.Id == id, ct) ?? throw ErrorCodes.NotFoundError("Lokalita");
        var (name, note, externalId) = Clean(req.Name, req.Note, req.ExternalId);
        if (req.IsActive) await RequireFreeNameAsync(db.Sites.Where(x => x.IsActive && x.Name == name && x.Id != id), "Aktivní lokalita", name, ct);
        var changes = new List<FieldChange>();
        Set(changes, "name", site.Name, name, v => site.Name = v);
        Set(changes, "note", site.Note, note, v => site.Note = v);
        Set(changes, "externalId", site.ExternalId, externalId, v => site.ExternalId = v);
        Set(changes, "isActive", site.IsActive, req.IsActive, v => site.IsActive = v);
        if (changes.Count > 0)
        {
            site.UpdatedAt = clock.UtcNow;
            events.Append(EventTypes.LookupUpdated, nameof(Site), site.Id, changes: changes);
            await db.SaveChangesAsync(ct);
        }
        return await GetSiteAsync(id, ct);
    }

    private async Task<LookupAdminItemDto> GetSiteAsync(int id, CancellationToken ct) =>
        (await ListSitesAsync(ct)).Single(x => x.Id == id);

    // ---- machines ----

    public async Task<List<LookupAdminItemDto>> ListMachinesAsync(CancellationToken ct = default)
    {
        var used = await db.Courses.Where(c => c.MachineId != null).GroupBy(c => c.MachineId!.Value)
            .Select(g => new { g.Key, Count = g.Count() }).ToDictionaryAsync(x => x.Key, x => x.Count, ct);
        return (await db.Machines.AsNoTracking().OrderByDescending(x => x.IsActive).ThenBy(x => x.Name).ToListAsync(ct))
            .Select(x => new LookupAdminItemDto(x.Id, x.Name, x.Note, x.ExternalId, x.IsActive, used.GetValueOrDefault(x.Id))).ToList();
    }

    public async Task<LookupAdminItemDto> CreateMachineAsync(SaveLookupItemRequest req, CancellationToken ct = default)
    {
        var (name, note, externalId) = Clean(req.Name, req.Note, req.ExternalId);
        if (req.IsActive) await RequireFreeNameAsync(db.Machines.Where(x => x.IsActive && x.Name == name), "Aktivní přístroj", name, ct);
        var machine = new Machine { Name = name, Note = note, ExternalId = externalId, IsActive = req.IsActive, CreatedAt = clock.UtcNow };
        await CreateAsync(db.Machines, machine, () => machine.Id, nameof(Machine), Fields(machine.Name, machine.Note, machine.ExternalId, machine.IsActive), ct);
        return await GetMachineAsync(machine.Id, ct);
    }

    public async Task<LookupAdminItemDto> UpdateMachineAsync(int id, SaveLookupItemRequest req, CancellationToken ct = default)
    {
        var machine = await db.Machines.FirstOrDefaultAsync(x => x.Id == id, ct) ?? throw ErrorCodes.NotFoundError("Přístroj");
        var (name, note, externalId) = Clean(req.Name, req.Note, req.ExternalId);
        if (req.IsActive) await RequireFreeNameAsync(db.Machines.Where(x => x.IsActive && x.Name == name && x.Id != id), "Aktivní přístroj", name, ct);
        var changes = new List<FieldChange>();
        Set(changes, "name", machine.Name, name, v => machine.Name = v);
        Set(changes, "note", machine.Note, note, v => machine.Note = v);
        Set(changes, "externalId", machine.ExternalId, externalId, v => machine.ExternalId = v);
        Set(changes, "isActive", machine.IsActive, req.IsActive, v => machine.IsActive = v);
        if (changes.Count > 0)
        {
            machine.UpdatedAt = clock.UtcNow;
            events.Append(EventTypes.LookupUpdated, nameof(Machine), machine.Id, changes: changes);
            await db.SaveChangesAsync(ct);
        }
        return await GetMachineAsync(id, ct);
    }

    private async Task<LookupAdminItemDto> GetMachineAsync(int id, CancellationToken ct) =>
        (await ListMachinesAsync(ct)).Single(x => x.Id == id);

    // ---- techniques ----

    public async Task<List<TechniqueAdminDto>> ListTechniquesAsync(CancellationToken ct = default)
    {
        var used = await db.Courses.Where(c => c.TechniqueId != null).GroupBy(c => c.TechniqueId!.Value)
            .Select(g => new { g.Key, Count = g.Count() }).ToDictionaryAsync(x => x.Key, x => x.Count, ct);
        return (await db.Techniques.AsNoTracking().OrderByDescending(x => x.IsActive).ThenBy(x => x.Name).ToListAsync(ct))
            .Select(x => new TechniqueAdminDto(x.Id, x.Name, x.Note, x.ExternalId, x.PlanningDays, x.RequiresVerification, x.IsActive,
                used.GetValueOrDefault(x.Id)))
            .ToList();
    }

    public async Task<TechniqueAdminDto> CreateTechniqueAsync(SaveTechniqueRequest req, CancellationToken ct = default)
    {
        var (name, note, externalId) = Clean(req.Name, req.Note, req.ExternalId);
        RequirePlanningDays(req.PlanningDays);
        if (req.IsActive) await RequireFreeNameAsync(db.Techniques.Where(x => x.IsActive && x.Name == name), "Aktivní technika", name, ct);
        var technique = new Technique
        {
            Name = name, Note = note, ExternalId = externalId, PlanningDays = req.PlanningDays,
            RequiresVerification = req.RequiresVerification, IsActive = req.IsActive, CreatedAt = clock.UtcNow,
        };
        var fields = Fields(technique.Name, technique.Note, technique.ExternalId, technique.IsActive);
        fields.Add(new FieldChange("planningDays", null, technique.PlanningDays));
        fields.Add(new FieldChange("requiresVerification", null, technique.RequiresVerification));
        await CreateAsync(db.Techniques, technique, () => technique.Id, nameof(Technique), fields, ct);
        return await GetTechniqueAsync(technique.Id, ct);
    }

    public async Task<TechniqueAdminDto> UpdateTechniqueAsync(int id, SaveTechniqueRequest req, CancellationToken ct = default)
    {
        var technique = await db.Techniques.FirstOrDefaultAsync(x => x.Id == id, ct) ?? throw ErrorCodes.NotFoundError("Technika");
        var (name, note, externalId) = Clean(req.Name, req.Note, req.ExternalId);
        RequirePlanningDays(req.PlanningDays);
        if (req.IsActive) await RequireFreeNameAsync(db.Techniques.Where(x => x.IsActive && x.Name == name && x.Id != id), "Aktivní technika", name, ct);
        var changes = new List<FieldChange>();
        Set(changes, "name", technique.Name, name, v => technique.Name = v);
        Set(changes, "note", technique.Note, note, v => technique.Note = v);
        Set(changes, "externalId", technique.ExternalId, externalId, v => technique.ExternalId = v);
        Set(changes, "planningDays", technique.PlanningDays, req.PlanningDays, v => technique.PlanningDays = v);
        Set(changes, "requiresVerification", technique.RequiresVerification, req.RequiresVerification, v => technique.RequiresVerification = v);
        Set(changes, "isActive", technique.IsActive, req.IsActive, v => technique.IsActive = v);
        if (changes.Count > 0)
        {
            technique.UpdatedAt = clock.UtcNow;
            events.Append(EventTypes.LookupUpdated, nameof(Technique), technique.Id, changes: changes);
            await db.SaveChangesAsync(ct);
        }
        return await GetTechniqueAsync(id, ct);
    }

    private async Task<TechniqueAdminDto> GetTechniqueAsync(int id, CancellationToken ct) =>
        (await ListTechniquesAsync(ct)).Single(x => x.Id == id);

    // ---- helpers ----

    /// <summary>Saves the new row, then its LookupCreated event, in one transaction (the event needs the row's id).</summary>
    private async Task CreateAsync<T>(DbSet<T> set, T entity, Func<int> id, string entityType, List<FieldChange> fields, CancellationToken ct)
        where T : class
    {
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        set.Add(entity);
        await db.SaveChangesAsync(ct);
        events.Append(EventTypes.LookupCreated, entityType, id(), changes: fields);
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
    }

    private static List<FieldChange> Fields(string name, string? note, string? externalId, bool isActive) =>
    [
        new("name", null, name),
        new("note", null, note),
        new("externalId", null, externalId),
        new("isActive", null, isActive),
    ];

    private static (string Name, string? Note, string? ExternalId) Clean(string? name, string? note, string? externalId)
    {
        var n = name?.Trim() ?? "";
        Require(n.Length > 0, "Název je povinný.");
        Require(n.Length <= 100, "Název může mít nejvýš 100 znaků.");
        var ext = Blank(externalId);
        Require(ext is null || ext.Length <= 50, "External ID může mít nejvýš 50 znaků.");
        return (n, Blank(note), ext);
    }

    private static void RequirePlanningDays(int? days) =>
        Require(days is null or >= 0 and <= MaxPlanningDays, $"Počet dní na plánování musí být 0 až {MaxPlanningDays}.");

    /// <summary>Two active rows of one kind may not share a name (the forms would offer both). Inactive duplicates are fine.</summary>
    private static async Task RequireFreeNameAsync<T>(IQueryable<T> sameName, string what, string name, CancellationToken ct)
    {
        if (await sameName.AnyAsync(ct))
            throw new DomainException(ErrorCodes.LookupNameTaken, $"{what} s názvem {name} už existuje.");
    }

    private static void Require(bool condition, string message)
    {
        if (!condition) throw new DomainException(ErrorCodes.Validation, message);
    }

    private static string? Blank(string? s) => string.IsNullOrWhiteSpace(s) ? null : s.Trim();

    private static void Set<T>(List<FieldChange> changes, string field, T old, T value, Action<T> apply)
    {
        if (EqualityComparer<T>.Default.Equals(old, value)) return;
        changes.Add(new FieldChange(field, old, value));
        apply(value);
    }
}
