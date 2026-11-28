using System.Data;
using System.Globalization;
using Microsoft.Data.SqlClient;

namespace RtCareFlow.App.Features.Ai.Widgets;

public sealed record WidgetColumn(string Name, string Type);

public sealed record WidgetQueryResult(
    IReadOnlyList<WidgetColumn> Columns,
    IReadOnlyList<Dictionary<string, object?>> Rows,
    bool Truncated);

/// <summary>Thrown for SQL that the guard refuses or SQL Server rejects; the message is safe to show to Gemini.</summary>
public sealed class WidgetQueryException(string message) : Exception(message);

/// <summary>
/// Runs a widget's SELECT as the DB user <c>widget_reader</c> (SELECT on schema <c>widgets</c> only), with "today"
/// and the current user in SESSION_CONTEXT, a 5 s timeout and at most <see cref="MaxRows"/> rows.
/// </summary>
public sealed class WidgetQueryRunner(IConfiguration config)
{
    public const int MaxRows = 1000;

    /// <summary>The app's "today": App:Today (the pack data is from September 2026) or the real date. Same rule as the core AppClock.</summary>
    public DateOnly Today => DateOnly.TryParse(config["App:Today"], CultureInfo.InvariantCulture, out var d)
        ? d
        : DateOnly.FromDateTime(DateTime.Now);

    public async Task<WidgetQueryResult> RunAsync(string sql, int userId, CancellationToken ct)
    {
        if (WidgetSqlGuard.Validate(sql) is { } error) throw new WidgetQueryException(error);

        // No pooling: an impersonated session (EXECUTE AS) must never be handed to another request.
        var cs = new SqlConnectionStringBuilder(config.GetConnectionString("Default")) { Pooling = false }.ConnectionString;
        await using var connection = new SqlConnection(cs);
        await connection.OpenAsync(ct);

        await using (var context = connection.CreateCommand())
        {
            context.CommandText =
                "EXEC sp_set_session_context @key = N'Today', @value = @today, @read_only = 1;" +
                "EXEC sp_set_session_context @key = N'UserId', @value = @userId, @read_only = 1;";
            context.Parameters.Add(new SqlParameter("@today", SqlDbType.Date) { Value = Today.ToDateTime(TimeOnly.MinValue) });
            context.Parameters.Add(new SqlParameter("@userId", SqlDbType.Int) { Value = userId });
            await context.ExecuteNonQueryAsync(ct);
        }

        await using var command = connection.CreateCommand();
        command.CommandTimeout = 5;
        command.CommandText = "EXECUTE AS USER = 'widget_reader';\n" + sql.TrimEnd().TrimEnd(';') + "\n;REVERT;";

        try
        {
            await using var reader = await command.ExecuteReaderAsync(ct);
            var columns = Enumerable.Range(0, reader.FieldCount)
                .Select(i => new WidgetColumn(reader.GetName(i), TypeName(reader.GetFieldType(i))))
                .ToList();
            var rows = new List<Dictionary<string, object?>>();
            var truncated = false;
            while (await reader.ReadAsync(ct))
            {
                if (rows.Count == MaxRows)
                {
                    truncated = true;
                    command.Cancel();
                    break;
                }
                var row = new Dictionary<string, object?>(columns.Count);
                for (var i = 0; i < columns.Count; i++)
                    row[UniqueName(row, columns[i].Name, i)] = Normalize(reader.IsDBNull(i) ? null : reader.GetValue(i));
                rows.Add(row);
            }
            return new WidgetQueryResult(columns, rows, truncated);
        }
        catch (SqlException ex) when (!ct.IsCancellationRequested)
        {
            throw new WidgetQueryException(ex.Number == -2
                ? "Dotaz trval déle než 5 s. Zjednoduš ho."
                : "SQL Server: " + ex.Message);
        }
    }

    private static string UniqueName(Dictionary<string, object?> row, string name, int index) =>
        string.IsNullOrEmpty(name) ? $"col{index + 1}" : row.ContainsKey(name) ? $"{name}_{index + 1}" : name;

    private static string TypeName(Type t) => Type.GetTypeCode(t) switch
    {
        TypeCode.Boolean => "bool",
        TypeCode.Byte or TypeCode.Int16 or TypeCode.Int32 or TypeCode.Int64 or TypeCode.Decimal or TypeCode.Double
            or TypeCode.Single => "number",
        TypeCode.DateTime => "date",
        _ => "text",
    };

    private static object? Normalize(object? value) => value switch
    {
        DateTime d when d.TimeOfDay == TimeSpan.Zero => d.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
        DateTime d => d.ToString("yyyy-MM-dd'T'HH:mm", CultureInfo.InvariantCulture),
        DateTimeOffset d => d.ToString("yyyy-MM-dd'T'HH:mm", CultureInfo.InvariantCulture),
        decimal m => (double)m,
        byte b => (int)b,
        short s => (int)s,
        Guid g => g.ToString(),
        byte[] => "(binary)",
        _ => value,
    };
}
