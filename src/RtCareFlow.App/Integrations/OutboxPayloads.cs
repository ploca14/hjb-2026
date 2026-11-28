using System.Text.Json;
using System.Text.Json.Serialization;
using RtCareFlow.App.Domain;

namespace RtCareFlow.App.Integrations;

public sealed class AriaOptions
{
    public string BaseUrl { get; set; } = "http://localhost:5090";
    public string ApiKey { get; set; } = "demo-aria-key";
    public string UserName { get; set; } = "rtcareflow";
    public string Password { get; set; } = "rtcareflow";
    /// <summary>Folder for physicist assignment batch CSVs.</summary>
    public string BatchFolder { get; set; } = "./data/aria-out";
    /// <summary>AreaName sent to ARIA (tracks who created the record).</summary>
    public string AreaName { get; set; } = "RT-CareFlow";
    public int TimeoutSeconds { get; set; } = 15;
}

public sealed class OutboxOptions
{
    public bool Enabled { get; set; } = true;
    public double PollSeconds { get; set; } = 2;
    public int MaxAttempts { get; set; } = 10;
    public int BaseDelaySeconds { get; set; } = 5;
    public int MaxDelaySeconds { get; set; } = 300;
}

public static class OutboxMessageTypes
{
    public const string AssignmentNotice = "AssignmentNotice";
}

/// <summary>Notification.Type values.</summary>
public static class NotificationTypes
{
    public const string StepHandover = "StepHandover";
    public const string DeadlineMissed = "DeadlineMissed";
}

/// <summary>Our outbound ARIA message (CONTRACTS.md § 6). Stored as OutboxMessage.Payload.</summary>
public sealed record AssignmentNotice(
    string Action,
    AssignmentPatient Patient,
    AssignmentSeries Series,
    IReadOnlyList<string> Courses,
    AssignmentWorker Worker,
    DateTime ActionAt,
    long EventId);

public sealed record AssignmentPatient(string BirthNumber, string LastName, string FirstName);
public sealed record AssignmentSeries(int Id, string Code);
public sealed record AssignmentWorker(int UserId, string? ExternalId, string Name, string Role);

public static class OutboxJson
{
    public static readonly JsonSerializerOptions Options = new(JsonSerializerDefaults.Web)
    {
        DefaultIgnoreCondition = JsonIgnoreCondition.Never,
        Encoder = System.Text.Encodings.Web.JavaScriptEncoder.UnsafeRelaxedJsonEscaping,
    };

    public static string Serialize<T>(T value) => JsonSerializer.Serialize(value, Options);
    public static T Deserialize<T>(string json) => JsonSerializer.Deserialize<T>(json, Options)!;
}

/// <summary>Retry schedule: 2^attempts × base (capped), Dead after MaxAttempts.</summary>
public static class OutboxBackoff
{
    public static TimeSpan Delay(int attempts, OutboxOptions o) =>
        TimeSpan.FromSeconds(Math.Min(Math.Pow(2, attempts) * o.BaseDelaySeconds, o.MaxDelaySeconds));

    /// <summary>Applies a failed attempt to the message.</summary>
    public static void Fail(Domain.OutboxMessage m, string error, DateTime now, OutboxOptions o)
    {
        m.Attempts++;
        m.LastError = error.Length > 1000 ? error[..1000] : error;
        if (m.Attempts >= o.MaxAttempts)
        {
            m.Status = OutboxStatus.Dead;
            m.NextAttemptAt = null;
        }
        else
        {
            m.Status = OutboxStatus.Failed;
            m.NextAttemptAt = now + Delay(m.Attempts, o);
        }
    }
}
