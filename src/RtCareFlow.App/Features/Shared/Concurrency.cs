using System.Linq.Expressions;
using Microsoft.EntityFrameworkCore;
using RtCareFlow.App.Data;
using RtCareFlow.App.Domain;

namespace RtCareFlow.App.Features.Shared;

public static class TransactionExtensions
{
    /// <summary>Starts a transaction, or returns null when the caller already runs in one (then the caller commits).</summary>
    public static async Task<Microsoft.EntityFrameworkCore.Storage.IDbContextTransaction?> BeginOrJoinAsync(this AppDbContext db, CancellationToken ct) =>
        db.Database.CurrentTransaction is null ? await db.Database.BeginTransactionAsync(ct) : null;
}

/// <summary>
/// Optimistic concurrency per record (docs/CONTRACTS.md § Concurrency). The row's SQL Server <c>rowversion</c> travels
/// to the client as the opaque base64 <c>version</c>; a form save sends it back and it is compared for the target row only.
/// </summary>
public static class RowVersions
{
    public static string Encode(byte[]? rowVersion) => rowVersion is { Length: > 0 } ? Convert.ToBase64String(rowVersion) : "";

    /// <summary>400 <c>Validation</c> for a missing or malformed version.</summary>
    public static byte[] Decode(string? version)
    {
        if (string.IsNullOrWhiteSpace(version)) throw new DomainException(ErrorCodes.Validation, "Chybí verze záznamu (version).");
        try { return Convert.FromBase64String(version); }
        catch (FormatException) { throw new DomainException(ErrorCodes.Validation, "Verze záznamu (version) není platná."); }
    }

    /// <summary>
    /// Compares the client's version with the loaded row's, explicitly and before any no-op early return, then pins it as the
    /// EF original value so a write that races between this check and the commit still fails (DbUpdateConcurrencyException → 409).
    /// </summary>
    public static async Task RequireAsync<T>(AppDbContext db, T entity, Expression<Func<T, byte[]>> rowVersion, string? version,
        string entityType, int entityId, CancellationToken ct) where T : class
    {
        var expected = Decode(version);
        var entry = db.Entry(entity);
        var property = entry.Property(rowVersion);
        if (!((byte[])property.CurrentValue!).AsSpan().SequenceEqual(expected))
            throw await ConcurrencyConflictException.CreateAsync(db, entityType, entityId, ct);
        property.OriginalValue = expected;
    }
}

/// <summary>409 <c>ConcurrencyConflict</c>: someone saved this record after the client read it.</summary>
public sealed class ConcurrencyConflictException(string? changedBy, DateTime? changedAt)
    : DomainException(ErrorCodes.ConcurrencyConflict, "Záznam mezitím upravil někdo jiný.")
{
    public string? ChangedBy { get; } = changedBy;
    public DateTime? ChangedAt { get; } = changedAt;

    /// <summary>Reads who changed the entity last, and when, from its newest event.</summary>
    public static async Task<ConcurrencyConflictException> CreateAsync(AppDbContext db, string entityType, int entityId, CancellationToken ct)
    {
        var last = await db.Events.AsNoTracking()
            .Where(e => e.EntityType == entityType && e.EntityId == entityId)
            .OrderByDescending(e => e.Id)
            .Select(e => new { e.UserId, e.OccurredAt })
            .FirstOrDefaultAsync(ct);
        // „Jméno Příjmení“ for prose (the event's own Actor is the surname-first display name); null for system actors.
        var who = last?.UserId is { } uid
            ? await db.Users.AsNoTracking().Where(u => u.Id == uid).Select(u => (u.FirstName + " " + u.LastName).Trim()).FirstOrDefaultAsync(ct)
            : null;
        return new ConcurrencyConflictException(string.IsNullOrWhiteSpace(who) ? null : who, last?.OccurredAt);
    }
}
