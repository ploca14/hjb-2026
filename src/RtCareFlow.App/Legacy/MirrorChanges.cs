using Microsoft.EntityFrameworkCore;
using RtCareFlow.App.Data;
using RtCareFlow.App.Domain;
using RtCareFlow.App.Events;

namespace RtCareFlow.App.Legacy;

public sealed partial class LegacyImporter
{
    private sealed record MirrorData(
        Dictionary<string, User> Users, Dictionary<int, Site> Sites, Dictionary<int, Technique> Techniques,
        Dictionary<int, Machine> Machines, Dictionary<int, Patient> Patients, Dictionary<int, Series> Series,
        Dictionary<int, Course> Courses, Dictionary<string, int> LiveBirthNumbers)
    {
        public static async Task<MirrorData> LoadAsync(AppDbContext db, CancellationToken ct)
        {
            var users = await db.Users.Where(x => x.LegacyKey != null).ToDictionaryAsync(x => x.LegacyKey!, ct);
            var sites = await db.Sites.Where(x => x.LegacyId != null).ToDictionaryAsync(x => x.LegacyId!.Value, ct);
            var techniques = await db.Techniques.Where(x => x.LegacyId != null).ToDictionaryAsync(x => x.LegacyId!.Value, ct);
            var machines = await db.Machines.Where(x => x.LegacyId != null).ToDictionaryAsync(x => x.LegacyId!.Value, ct);
            var patients = await db.Patients.Where(x => x.LegacyId != null)
                .Include(x => x.Series.Where(s => s.LegacyId == null && !s.IsDeleted))
                .ToDictionaryAsync(x => x.LegacyId!.Value, ct);
            var birthNumbers = await db.Patients.Where(x => !x.IsDeleted)
                .ToDictionaryAsync(x => x.BirthNumber, x => x.LegacyId ?? 0, ct);
            var series = await db.Series.Where(x => x.LegacyId != null)
                .Include(x => x.Courses).Include(x => x.Steps).AsSplitQuery()
                .ToDictionaryAsync(x => x.LegacyId!.Value, ct);
            var courses = await db.Courses.Where(x => x.LegacyId != null).Include(x => x.Series)
                .ToDictionaryAsync(x => x.LegacyId!.Value, ct);
            return new(users, sites, techniques, machines, patients, series, courses, birthNumbers);
        }

        public void MarkMissing(AccessSnapshot snapshot)
        {
            foreach (var patient in Patients.Values)
                if (!snapshot.SeriesIds.Contains(patient.LegacyId!.Value) && patient.Series.All(s => s.LegacyId != null || s.IsDeleted))
                    patient.IsDeleted = true;
            foreach (var series in Series.Values)
                if (!snapshot.SeriesIds.Contains(series.LegacyId!.Value))
                    series.IsDeleted = true;
            foreach (var course in Courses.Values)
                if (!snapshot.CourseIds.Contains(course.LegacyId!.Value) || !snapshot.SeriesIds.Contains(course.Series.LegacyId ?? 0))
                    course.IsActive = false;
        }

        public LegacyData ExcludeBirthNumberConflicts(AccessSnapshot snapshot)
        {
            var conflicts = new HashSet<int>();
            foreach (var patient in snapshot.Data.Patients)
            {
                if (!LiveBirthNumbers.TryGetValue(patient.BirthNumber, out var owner) || owner == patient.Id) continue;
                if (Patients.TryGetValue(owner, out var old) && old.IsDeleted) continue;
                conflicts.Add(patient.Id);
                snapshot.Issues.Add(new("AccessSeries", patient.Id, DataIssueRules.InvalidAccessPatient,
                    "Sérii nelze načíst. Rodné číslo už v RT-CareFlow patří jinému záznamu."));
            }
            return snapshot.Data with
            {
                Patients = snapshot.Data.Patients.Where(p => !conflicts.Contains(p.Id)).ToList(),
                Series = snapshot.Data.Series.Where(s => !conflicts.Contains(s.PatientId)).ToList(),
                Courses = snapshot.Data.Courses.Where(c => !conflicts.Contains(c.SeriesId)).ToList(),
            };
        }
    }

    private sealed class MirrorChanges(MirrorData existing)
    {
        private readonly List<(object Entity, EntityState State, string? Change)> changes = [];
        public MirrorData Existing { get; } = existing;
        public int Created => changes.Count(c => c.State == EntityState.Added);
        public int Updated => changes.Count - Created - Deleted;
        public int Deleted => changes.Count(c => c.Change == "deleted");

        public void CaptureChanges(AppDbContext db, DateTime now)
        {
            db.ChangeTracker.DetectChanges();
            foreach (var entry in db.ChangeTracker.Entries().ToList())
            {
                if (entry.State is not (EntityState.Added or EntityState.Modified or EntityState.Deleted)) continue;
                var change = entry.Entity switch
                {
                    Patient p when entry.Property(nameof(Patient.IsDeleted)).IsModified => p.IsDeleted ? "deleted" : "restored",
                    Series s when entry.Property(nameof(Series.IsDeleted)).IsModified => s.IsDeleted ? "deleted" : "restored",
                    Course c when entry.Property(nameof(Course.IsActive)).IsModified => c.IsActive ? "restored" : "deleted",
                    WorkflowStepState when entry.State == EntityState.Deleted => "removed",
                    _ => null,
                };
                changes.Add((entry.Entity, entry.State, change));
                if (entry.State == EntityState.Modified && entry.Entity is Patient or Series or Course)
                    entry.Property("UpdatedAt").CurrentValue = now;
            }
        }

        public void AppendEvents(IEventLog events)
        {
            foreach (var (entity, state, change) in changes)
            {
                var created = state == EntityState.Added;
                switch (entity)
                {
                    case Patient p:
                        events.Append(change switch
                        {
                            "deleted" => EventTypes.PatientDeleted,
                            "restored" => EventTypes.PatientRestored,
                            _ => created ? EventTypes.PatientCreated : EventTypes.PatientUpdated,
                        }, nameof(Patient), p.Id, patientId: p.Id, data: new { source = "access", p.LegacyId },
                            reason: change == "deleted" ? "Záznam už není v Accessu." : null);
                        break;
                    case Series s:
                        events.Append(change switch
                        {
                            "deleted" => EventTypes.SeriesDeleted,
                            "restored" => EventTypes.SeriesRestored,
                            _ => created ? EventTypes.SeriesCreated : EventTypes.SeriesUpdated,
                        }, nameof(Series), s.Id, s.Id, s.PatientId, data: new { source = "access", s.LegacyId, s.Number, s.StartDate },
                            reason: change == "deleted" ? "Série byla odstraněna v Accessu." : null);
                        break;
                    case Course c:
                        events.Append(created ? EventTypes.CourseAdded : EventTypes.CourseUpdated,
                            nameof(Course), c.Id, c.SeriesId, c.Series.PatientId,
                            data: new { source = "access", c.LegacyId, c.Number, c.IsActive });
                        break;
                    case WorkflowStepState step:
                        events.Append(EventTypes.PilotStepUpdated, nameof(WorkflowStepState), step.Id, step.SeriesId,
                            data: new { step.Step, step.Status, step.DueDate, change });
                        break;
                    case User u:
                        events.Append(created ? EventTypes.UserCreated : EventTypes.UserUpdated, nameof(User), u.Id,
                            data: new { source = "access", u.LegacyKey });
                        break;
                    case Site s:
                        events.Append(EventTypes.LookupCreated, nameof(Site), s.Id, data: new { source = "access", s.LegacyId });
                        break;
                    case Technique t:
                        events.Append(EventTypes.LookupCreated, nameof(Technique), t.Id, data: new { source = "access", t.LegacyId });
                        break;
                    case Machine m:
                        events.Append(EventTypes.LookupCreated, nameof(Machine), m.Id, data: new { source = "access", m.LegacyId });
                        break;
                }
            }
        }
    }
}
