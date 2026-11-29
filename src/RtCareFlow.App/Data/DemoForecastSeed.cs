using Microsoft.EntityFrameworkCore;
using RtCareFlow.App.Domain;
using RtCareFlow.App.Events;

namespace RtCareFlow.App.Data;

internal static class DemoForecastSeed
{
    private const string LastName = "DEMO";
    private const string Note = "DEMO: Ukázka vyrovnání vytížení skupiny LU1 / LU4 / LU5.";
    private static readonly DateOnly SimulationDate = new(2026, 11, 27);
    // The first working day beyond the sample bookings for all three machines in the group.
    private static readonly DateOnly StartDate = new(2026, 12, 7);

    public static async Task SeedAsync(AppDbContext db, IWorkflowService workflow, IEventLog events, IAppClock clock)
    {
        if (!await db.LegacyImportRuns.AnyAsync(run => run.Succeeded)) return;

        var machineId = await db.Machines.Where(m => m.Name == "LU4" && m.IsActive)
            .Select(m => (int?)m.Id).FirstOrDefaultAsync();
        var techniqueId = await db.Techniques.Where(t => t.Name == "IMRT" && t.IsActive)
            .Select(t => (int?)t.Id).FirstOrDefaultAsync();
        if (machineId is null || techniqueId is null) return;

        var fixtures = Enumerable.Range(1, 12)
            .Select(number => (BirthNumber: $"99999912{number:00}", FirstName: $"Vyrovnání {number:00}"))
            .ToArray();
        var birthNumbers = fixtures.Select(fixture => fixture.BirthNumber).ToArray();
        await using var transaction = await db.Database.BeginTransactionAsync();
        await db.Database.ExecuteSqlRawAsync("""
            DECLARE @result int;
            EXEC @result = sp_getapplock @Resource = N'DemoForecastSeed', @LockMode = N'Exclusive',
                @LockOwner = N'Transaction', @LockTimeout = 30000;
            IF @result < 0 THROW 50001, 'Could not lock the forecast seed.', 1;
            """);

        var patients = await db.Patients.Where(p => birthNumbers.Contains(p.BirthNumber))
            .Include(p => p.Series).ToDictionaryAsync(p => p.BirthNumber);

        foreach (var (birthNumber, firstName) in fixtures)
        {
            if (patients.TryGetValue(birthNumber, out var patient))
            {
                if (patient.LastName != LastName || patient.FirstName != firstName || patient.Series.Count != 0)
                    continue;
            }
            else
            {
                patient = new Patient
                {
                    BirthNumber = birthNumber, FirstName = firstName, LastName = LastName, CreatedAt = clock.UtcNow,
                };
                db.Patients.Add(patient);
                await db.SaveChangesAsync();
                events.Append(EventTypes.PatientCreated, nameof(Patient), patient.Id, patientId: patient.Id);
            }

            var series = await workflow.CreateSeriesAsync(patient.Id, new NewSeries(null, SimulationDate, null, StartDate, Note));
            await workflow.AddCourseAsync(series.Id, new NewCourse(null, null, techniqueId, machineId, Note));
        }

        await transaction.CommitAsync();
    }
}
