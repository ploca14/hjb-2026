using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using RtCareFlow.App.Data;
using RtCareFlow.App.Domain;
using RtCareFlow.App.Events;

namespace RtCareFlow.App.Legacy;

/// <summary>
/// Demo only: the pack's anonymised surnames (Kowalski, Batbayar, "K-anonym", …) are hard to say and to dictate, so
/// `DemoNames.json` lays common Czech surnames over the migrated patients and staff. The pack stays untouched.
/// Runs at every startup, after the legacy import, so an already-seeded database picks the names up too. A name is
/// changed only while it still equals the pack's original, so edits made in the app are kept and a second run does
/// nothing. A fresh database gets the names inside the legacy import itself (<c>recordChanges: false</c>), so the
/// event log starts clean; an older database gets a PatientUpdated / UserUpdated event per renamed person. Turn off
/// with `Legacy:DemoNames=false`.
/// </summary>
public static class DemoNames
{
    public sealed record Entry(string? BirthNumber, string? LegacyKey, string FirstName, string From, string To);
    public sealed record Map(List<Entry> Patients, List<Entry> Staff);

    private const string Reason = "Demo: česká příjmení místo anonymizovaných";

    public static Map Load()
    {
        using var stream = typeof(DemoNames).Assembly.GetManifestResourceStream("DemoNames.json")
            ?? throw new InvalidOperationException("DemoNames.json resource missing");
        return JsonSerializer.Deserialize<Map>(stream, new JsonSerializerOptions(JsonSerializerDefaults.Web))!;
    }

    public static async Task<int> ApplyAsync(AppDbContext db, TimeProvider time, bool recordChanges = true, CancellationToken ct = default)
    {
        var map = Load();
        var events = new EventLog(db, new SystemActor(LegacyImporter.Actor), time);
        var now = time.GetUtcNow().UtcDateTime;
        var changed = 0;

        var patients = map.Patients.ToDictionary(e => e.BirthNumber!);
        var bns = patients.Keys.ToList();
        foreach (var p in await db.Patients.Where(p => p.LegacyId != null && bns.Contains(p.BirthNumber)).ToListAsync(ct))
        {
            var e = patients[p.BirthNumber];
            if (p.LastName != e.From || p.FirstName != e.FirstName) continue;
            p.LastName = e.To;
            changed++;
            if (!recordChanges) continue;
            p.UpdatedAt = now;
            events.Append(EventTypes.PatientUpdated, nameof(Patient), p.Id, patientId: p.Id,
                changes: [new FieldChange("lastName", e.From, e.To)], reason: Reason);
        }

        var staff = map.Staff.ToDictionary(e => e.LegacyKey!);
        var keys = staff.Keys.ToList();
        foreach (var u in await db.Users.Where(u => u.LegacyKey != null && keys.Contains(u.LegacyKey)).ToListAsync(ct))
        {
            var e = staff[u.LegacyKey!];
            if (u.LastName != e.From || u.FirstName != e.FirstName) continue;
            u.LastName = e.To;
            changed++;
            if (!recordChanges) continue;
            u.UpdatedAt = now;
            events.Append(EventTypes.UserUpdated, nameof(User), u.Id, changes: [new FieldChange("lastName", e.From, e.To)], reason: Reason);
        }

        if (changed > 0) await db.SaveChangesAsync(ct);
        return changed;
    }
}
