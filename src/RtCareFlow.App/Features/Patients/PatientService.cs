using Microsoft.EntityFrameworkCore;
using RtCareFlow.App.Data;
using RtCareFlow.App.Domain;
using RtCareFlow.App.Events;
using RtCareFlow.App.Features.SeriesFeature;
using RtCareFlow.App.Features.Shared;

namespace RtCareFlow.App.Features.Patients;

public sealed class PatientService(AppDbContext db, SeriesQueries seriesQueries, IEventLog events, IAppClock clock)
{
    public async Task<List<PatientDto>> SearchAsync(string? search, CancellationToken ct = default)
    {
        var q = db.Patients.AsNoTracking().Where(p => !p.IsDeleted);
        if (!string.IsNullOrWhiteSpace(search))
        {
            var term = search.Trim().Replace("/", "");
            q = q.Where(p => p.BirthNumber.Contains(term) || p.LastName.Contains(term) || p.FirstName.Contains(term));
        }
        var rows = await q.OrderBy(p => p.LastName).ThenBy(p => p.FirstName).Take(200)
            .Select(p => new { p.Id, p.BirthNumber, p.LastName, p.FirstName, Count = p.Series.Count(s => !s.IsDeleted), p.RowVersion })
            .ToListAsync(ct);
        return rows.Select(p => new PatientDto(p.Id, p.BirthNumber, p.LastName, p.FirstName, p.Count, RowVersions.Encode(p.RowVersion))).ToList();
    }

    public async Task<PatientDetailDto> GetAsync(int id, CancellationToken ct = default)
    {
        var p = await db.Patients.AsNoTracking().FirstOrDefaultAsync(x => x.Id == id && !x.IsDeleted, ct) ?? throw ErrorCodes.NotFoundError("Pacient");
        return new PatientDetailDto(p.Id, p.BirthNumber, p.LastName, p.FirstName, await seriesQueries.ListForPatientAsync(id, ct), RowVersions.Encode(p.RowVersion));
    }

    public async Task<PatientDto> CreateAsync(CreatePatientRequest req, CancellationToken ct = default)
    {
        var birthNumber = NormalizeBirthNumber(req.BirthNumber);
        RequireName(req.LastName, req.FirstName);
        if (await db.Patients.AnyAsync(p => p.BirthNumber == birthNumber && !p.IsDeleted, ct))
            throw new DomainException(ErrorCodes.BirthNumberExists, "Pacient s tímto rodným číslem už existuje.");

        var patient = new Patient
        {
            BirthNumber = birthNumber,
            LastName = req.LastName.Trim(),
            FirstName = req.FirstName.Trim(),
            CreatedAt = clock.UtcNow,
        };
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        db.Patients.Add(patient);
        try { await db.SaveChangesAsync(ct); }
        catch (DbUpdateException ex) when (DuplicateKeyExceptionHandler.IsDuplicateKey(ex))
        {
            // Lost the race with a parallel request that passed the same check; the message must not carry the value.
            throw new DomainException(ErrorCodes.BirthNumberExists, "Pacient s tímto rodným číslem už existuje.");
        }
        events.Append(EventTypes.PatientCreated, nameof(Patient), patient.Id, patientId: patient.Id,
            data: new { patient.BirthNumber, patient.LastName, patient.FirstName, source = "manual" });
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return new PatientDto(patient.Id, patient.BirthNumber, patient.LastName, patient.FirstName, 0, RowVersions.Encode(patient.RowVersion));
    }

    public async Task<PatientDto> UpdateAsync(int id, UpdatePatientRequest req, CancellationToken ct = default)
    {
        var p = await db.Patients.FirstOrDefaultAsync(x => x.Id == id && !x.IsDeleted, ct) ?? throw ErrorCodes.NotFoundError("Pacient");
        // The version is compared before validation and before the "nothing changed" shortcut below.
        await RowVersions.RequireAsync(db, p, x => x.RowVersion, req.Version, nameof(Patient), p.Id, ct);
        RequireName(req.LastName, req.FirstName);
        var changes = new List<FieldChange>();
        SeriesService.Set(changes, "lastName", p.LastName, req.LastName.Trim(), v => p.LastName = v);
        SeriesService.Set(changes, "firstName", p.FirstName, req.FirstName.Trim(), v => p.FirstName = v);
        if (changes.Count > 0)
        {
            p.UpdatedAt = clock.UtcNow;
            events.Append(EventTypes.PatientUpdated, nameof(Patient), p.Id, patientId: p.Id, changes: changes, reason: SeriesService.Blank(req.Reason));
            await db.SaveChangesAsync(ct);
        }
        var count = await db.Series.CountAsync(s => s.PatientId == id && !s.IsDeleted, ct);
        return new PatientDto(p.Id, p.BirthNumber, p.LastName, p.FirstName, count, RowVersions.Encode(p.RowVersion));
    }

    /// <summary>
    /// Soft delete (<c>series.delete</c>): only a patient without live series (409 <c>PatientHasSeries</c> otherwise).
    /// A reason is mandatory and goes to the event log; the birth number is free for a new patient afterwards.
    /// </summary>
    public async Task DeleteAsync(int id, DeleteRequest req, CancellationToken ct = default)
    {
        var reason = SeriesService.RequireReason(req.Reason);
        var p = await db.Patients.FirstOrDefaultAsync(x => x.Id == id && !x.IsDeleted, ct) ?? throw ErrorCodes.NotFoundError("Pacient");
        if (await db.Series.AnyAsync(s => s.PatientId == id && !s.IsDeleted, ct))
            throw new DomainException(ErrorCodes.PatientHasSeries, "Pacient má aktivní série. Nejdřív smažte všechny jeho série.");
        p.IsDeleted = true;
        p.UpdatedAt = clock.UtcNow;
        events.Append(EventTypes.PatientDeleted, nameof(Patient), p.Id, patientId: p.Id,
            changes: [new FieldChange("isDeleted", false, true)], reason: reason);
        await db.SaveChangesAsync(ct);
    }

    /// <summary>9–10 digits, slash and spaces ignored ("861115/6316" → "8611156316").</summary>
    public static string NormalizeBirthNumber(string? value)
    {
        var digits = (value ?? "").Replace("/", "").Replace(" ", "").Trim();
        if (digits.Length is < 9 or > 10 || !digits.All(char.IsAsciiDigit))
            throw new DomainException(ErrorCodes.InvalidBirthNumber, "Rodné číslo musí mít 9–10 číslic.");
        return digits;
    }

    private static void RequireName(string? last, string? first)
    {
        if (string.IsNullOrWhiteSpace(last) || string.IsNullOrWhiteSpace(first))
            throw new DomainException(ErrorCodes.Validation, "Příjmení i jméno jsou povinné.");
    }
}
