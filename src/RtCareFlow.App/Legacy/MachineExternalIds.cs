using Microsoft.EntityFrameworkCore;
using RtCareFlow.App.Data;
using RtCareFlow.App.Domain;
using RtCareFlow.App.Events;

namespace RtCareFlow.App.Legacy;

/// <summary>
/// ARIA ids of the legacy accelerators. The pack adds <c>Urychlovac.ExternalID</c> ("4. doplneni db polozek") but seeds
/// no values; ARIA's own export (<c>6. pacienti LU/PatientActivity.csv</c>, column MachineId) and the fake ARIA's machine
/// appointments name the machines <c>TrueBeam_LU1</c> … <c>TrueBeam_LU5</c>. Keyed by the legacy UrychlovacID, because
/// the name is ambiguous: there are two "LU2" rows (4 = Varian Clinac 2100CD, inactive; 11 = TrueBeam, active).
/// Sites and techniques have no external source in the pack, so they get no external id.
/// </summary>
public static class MachineExternalIds
{
    public static readonly IReadOnlyDictionary<int, string> ByLegacyId = new Dictionary<int, string>
    {
        [3] = "TrueBeam_LU1",
        [11] = "TrueBeam_LU2",
        [5] = "TrueBeam_LU3",
        [6] = "TrueBeam_LU4",
        [10] = "TrueBeam_LU5",
    };

    /// <summary>
    /// For a database imported before the ids were known (the import itself sets them): fills the known id on each
    /// legacy machine that has none and was never created or edited in Správa → Číselníky (no LookupCreated /
    /// LookupUpdated event), unless another machine already uses that id. Every fill is a LookupUpdated event by
    /// system:migration, so a machine is filled at most once and an admin's later change, even clearing the id, is
    /// never overwritten. Returns the number of machines filled.
    /// </summary>
    public static async Task<int> BackfillAsync(AppDbContext db, TimeProvider time, CancellationToken ct = default)
    {
        var legacyIds = ByLegacyId.Keys.ToList();
        var candidates = await db.Machines
            .Where(m => m.ExternalId == null && m.LegacyId != null && legacyIds.Contains(m.LegacyId.Value))
            .OrderBy(m => m.Id).ToListAsync(ct);
        if (candidates.Count == 0) return 0;

        var ids = candidates.Select(m => m.Id).ToList();
        var edited = (await db.Events
            .Where(e => e.EntityType == nameof(Machine) && ids.Contains(e.EntityId)
                && (e.Type == EventTypes.LookupCreated || e.Type == EventTypes.LookupUpdated))
            .Select(e => e.EntityId).Distinct().ToListAsync(ct)).ToHashSet();
        var values = ByLegacyId.Values.ToList();
        var taken = (await db.Machines.Where(m => m.ExternalId != null && values.Contains(m.ExternalId))
            .Select(m => m.ExternalId!).ToListAsync(ct)).ToHashSet(StringComparer.OrdinalIgnoreCase);

        var events = new EventLog(db, new SystemActor(LegacyImporter.Actor), time);
        var now = time.GetUtcNow().UtcDateTime;
        var filled = 0;
        foreach (var machine in candidates.Where(m => !edited.Contains(m.Id)))
        {
            var externalId = ByLegacyId[machine.LegacyId!.Value];
            if (!taken.Add(externalId)) continue;
            machine.ExternalId = externalId;
            machine.UpdatedAt = now;
            events.Append(EventTypes.LookupUpdated, nameof(Machine), machine.Id, changes: [new FieldChange("externalId", null, externalId)]);
            filled++;
        }
        if (filled > 0) await db.SaveChangesAsync(ct);
        return filled;
    }
}
