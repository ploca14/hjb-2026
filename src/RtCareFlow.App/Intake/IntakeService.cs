using Microsoft.EntityFrameworkCore;
using RtCareFlow.App.Data;
using RtCareFlow.App.Domain;
using RtCareFlow.App.Events;

namespace RtCareFlow.App.Intake;

public sealed record IntakeReceipt(IntakeRecord Record, bool Replayed);

/// <summary>Receives CT simulations into the intake queue and resolves them (confirm / reject).</summary>
public interface IIntakeService
{
    /// <summary>Stores a validated row (idempotent) and writes IntakeReceived. Saves.</summary>
    Task<IntakeReceipt> ReceiveAsync(ValidIntakeRow row, IntakeSource source, string sourceSystem, string? requestId,
        int? batchId, CancellationToken ct = default);

    Task<List<IntakeDecisionResultDto>> ConfirmAsync(IReadOnlyList<int> ids, CancellationToken ct = default);
    Task<List<IntakeDecisionResultDto>> RejectAsync(IReadOnlyList<int> ids, string? reason, CancellationToken ct = default);
}

public sealed class IntakeService(
    AppDbContext db,
    IEventLog events,
    ICurrentActor actor,
    IWorkflowService workflow,
    IAppClock clock,
    ILogger<IntakeService> log) : IIntakeService
{
    public const string IntakeActor = "system:intake";

    public async Task<IntakeReceipt> ReceiveAsync(ValidIntakeRow row, IntakeSource source, string sourceSystem,
        string? requestId, int? batchId, CancellationToken ct = default)
    {
        var key = IntakeRules.IdempotencyKey(row.BirthNumber, row.CourseCode, row.CtSimulationDate);
        var existing = await db.IntakeRecords.AsNoTracking().FirstOrDefaultAsync(r => r.IdempotencyKey == key, ct);
        if (existing is not null) return new IntakeReceipt(existing, true);

        var record = new IntakeRecord
        {
            Source = source,
            SourceSystem = sourceSystem,
            RequestId = Truncate(requestId, 200),
            BatchId = batchId,
            IdempotencyKey = key,
            ReceivedAt = clock.UtcNow,
            BirthNumber = row.BirthNumber,
            LastName = row.LastName,
            FirstName = row.FirstName,
            CourseCode = row.CourseCode,
            CtSimulationDate = row.CtSimulationDate,
            Status = IntakeStatus.Pending,
        };
        (record.Proposal, record.PatientId, var seriesId) = await ProposeAsync(row.BirthNumber, row.SeriesNumber, ct);
        if (record.Proposal == IntakeProposal.SeriesExists) record.SeriesId = seriesId;

        db.IntakeRecords.Add(record);
        try
        {
            await db.SaveChangesAsync(ct);
        }
        catch (DbUpdateException)
        {
            // Concurrent duplicate (two requests at once): the unique index wins, return the stored one.
            db.ChangeTracker.Clear();
            var winner = await db.IntakeRecords.AsNoTracking().FirstOrDefaultAsync(r => r.IdempotencyKey == key, ct);
            if (winner is null) throw;
            return new IntakeReceipt(winner, true);
        }

        // API and folder intake come from a machine: system actor. A manual upload is the logged-in user's action,
        // so the event names who uploaded it. No patient names in the payload either way.
        var eventLog = source == IntakeSource.Upload ? events : new EventLog(db, new SystemActor(IntakeActor), TimeProvider.System);
        eventLog.Append(
            EventTypes.IntakeReceived, nameof(IntakeRecord), record.Id,
            data: new { source = record.Source.ToString(), sourceSystem, requestId = record.RequestId, proposal = record.Proposal.ToString() });
        await db.SaveChangesAsync(ct);
        log.LogInformation("Intake {IntakeId} received from {Source}/{System}, proposal {Proposal}",
            record.Id, source, sourceSystem, record.Proposal);
        return new IntakeReceipt(record, false);
    }

    private async Task<(IntakeProposal Proposal, int? PatientId, int? SeriesId)> ProposeAsync(string birthNumber, int seriesNumber,
        CancellationToken ct)
    {
        var patientId = await db.Patients.Where(p => p.BirthNumber == birthNumber && !p.IsDeleted).Select(p => (int?)p.Id).FirstOrDefaultAsync(ct);
        if (patientId is null) return (IntakeProposal.NewPatientAndSeries, null, null);
        var seriesId = await db.Series
            .Where(s => s.PatientId == patientId && s.Number == seriesNumber && !s.IsDeleted)
            .Select(s => (int?)s.Id).FirstOrDefaultAsync(ct);
        return seriesId is null
            ? (IntakeProposal.ExistingPatientNewSeries, patientId, null)
            : (IntakeProposal.SeriesExists, patientId, seriesId);
    }

    public async Task<List<IntakeDecisionResultDto>> ConfirmAsync(IReadOnlyList<int> ids, CancellationToken ct = default)
    {
        var results = new List<IntakeDecisionResultDto>();
        foreach (var id in ids.Distinct()) results.Add(await ConfirmOneAsync(id, ct));
        return results;
    }

    private async Task<IntakeDecisionResultDto> ConfirmOneAsync(int id, CancellationToken ct)
    {
        db.ChangeTracker.Clear();
        var record = await db.IntakeRecords.FirstOrDefaultAsync(r => r.Id == id, ct);
        if (record is null) return new IntakeDecisionResultDto(id, IntakeStatus.Failed, null, null, "Záznam neexistuje.");
        if (record.Status is not (IntakeStatus.Pending or IntakeStatus.Failed))
            return new IntakeDecisionResultDto(id, record.Status, record.PatientId, record.SeriesId, "Záznam už byl zpracován.");
        if (!IntakeRules.TryParseCourseCode(record.CourseCode, out var seriesNumber, out var courseNumber))
            return await FailAsync(record, "Neplatný kód kurzu.", ct);

        await using var tx = await db.Database.BeginTransactionAsync(ct);
        try
        {
            // Re-check the proposal against the current state (it may have changed since receipt).
            var (proposal, patientId, existingSeriesId) = await ProposeAsync(record.BirthNumber, seriesNumber, ct);
            record.Proposal = proposal;

            if (proposal == IntakeProposal.SeriesExists)
            {
                record.Status = IntakeStatus.Skipped;
                record.PatientId = patientId;
                record.SeriesId = existingSeriesId;
            }
            else
            {
                if (patientId is null)
                {
                    var patient = new Patient
                    {
                        BirthNumber = record.BirthNumber, LastName = record.LastName, FirstName = record.FirstName,
                        CreatedAt = clock.UtcNow,
                    };
                    db.Patients.Add(patient);
                    await db.SaveChangesAsync(ct);
                    events.Append(EventTypes.PatientCreated, nameof(Patient), patient.Id, patientId: patient.Id,
                        data: new { birthNumber = patient.BirthNumber, lastName = patient.LastName, firstName = patient.FirstName, source = "intake" });
                    await db.SaveChangesAsync(ct);
                    patientId = patient.Id;
                }

                var series = await workflow.CreateSeriesAsync(patientId.Value,
                    new NewSeries(seriesNumber, record.CtSimulationDate, null, null, null), ct);
                await workflow.AddCourseAsync(series.Id, new NewCourse(courseNumber, null, null, null, null), ct);
                record.Status = IntakeStatus.Confirmed;
                record.PatientId = patientId;
                record.SeriesId = series.Id;
            }

            record.Error = null;
            record.ResolvedAt = clock.UtcNow;
            record.ResolvedByUserId = actor.UserId;
            events.Append(EventTypes.IntakeConfirmed, nameof(IntakeRecord), record.Id, record.SeriesId, record.PatientId,
                data: new { patientId = record.PatientId, seriesId = record.SeriesId, proposal = record.Proposal.ToString() });
            await db.SaveChangesAsync(ct);
            await tx.CommitAsync(ct);
            return new IntakeDecisionResultDto(record.Id, record.Status, record.PatientId, record.SeriesId,
                record.Status == IntakeStatus.Skipped ? "Série už existuje – nic nebylo založeno." : null);
        }
        catch (DomainException ex)
        {
            await tx.RollbackAsync(ct);
            return await FailAsync(record, ex.Message, ct);
        }
        catch (DbUpdateException ex)
        {
            await tx.RollbackAsync(ct);
            log.LogWarning("Intake {IntakeId} confirm failed: {Error}", id, ex.GetType().Name);
            return await FailAsync(record, "Uložení selhalo (konflikt dat). Zkuste to znovu.", ct);
        }
    }

    private async Task<IntakeDecisionResultDto> FailAsync(IntakeRecord stale, string error, CancellationToken ct)
    {
        db.ChangeTracker.Clear();
        var record = await db.IntakeRecords.FirstAsync(r => r.Id == stale.Id, ct);
        record.Status = IntakeStatus.Failed;
        record.Error = error;
        await db.SaveChangesAsync(ct);
        return new IntakeDecisionResultDto(record.Id, record.Status, record.PatientId, record.SeriesId, error);
    }

    public async Task<List<IntakeDecisionResultDto>> RejectAsync(IReadOnlyList<int> ids, string? reason, CancellationToken ct = default)
    {
        db.ChangeTracker.Clear();
        var results = new List<IntakeDecisionResultDto>();
        var records = await db.IntakeRecords.Where(r => ids.Contains(r.Id)).ToListAsync(ct);
        foreach (var id in ids.Distinct())
        {
            var record = records.FirstOrDefault(r => r.Id == id);
            if (record is null)
            {
                results.Add(new IntakeDecisionResultDto(id, IntakeStatus.Failed, null, null, "Záznam neexistuje."));
                continue;
            }
            if (record.Status is not (IntakeStatus.Pending or IntakeStatus.Failed))
            {
                results.Add(new IntakeDecisionResultDto(id, record.Status, record.PatientId, record.SeriesId, "Záznam už byl zpracován."));
                continue;
            }
            record.Status = IntakeStatus.Rejected;
            record.ResolvedAt = clock.UtcNow;
            record.ResolvedByUserId = actor.UserId;
            events.Append(EventTypes.IntakeRejected, nameof(IntakeRecord), record.Id, reason: Truncate(reason, 1000));
            results.Add(new IntakeDecisionResultDto(id, record.Status, record.PatientId, record.SeriesId, null));
        }
        await db.SaveChangesAsync(ct);
        return results;
    }

    private static string? Truncate(string? s, int max) => s is null || s.Length <= max ? s : s[..max];
}
