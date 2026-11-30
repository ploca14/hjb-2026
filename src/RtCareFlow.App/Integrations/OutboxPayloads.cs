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

/// <summary>
/// Which outbox channels have settings. ARIA over HTTP needs address, key, user and password; e-mail needs a host. Empty =
/// "not configured": ARIA messages wait as Pending (nothing is attempted or failed) and no e-mails are queued.
/// </summary>
public static class ChannelAvailability
{
    public static bool AriaConfigured(AriaOptions o) =>
        !string.IsNullOrWhiteSpace(o.BaseUrl) && !string.IsNullOrWhiteSpace(o.ApiKey) &&
        !string.IsNullOrWhiteSpace(o.UserName) && !string.IsNullOrWhiteSpace(o.Password);

    public static bool EmailConfigured(SmtpOptions o) => !string.IsNullOrWhiteSpace(o.Host);

    public const string AriaWaiting = "ARIA není nastavena (ARIA_BASE_URL, ARIA_API_KEY, ARIA_USER, ARIA_PASSWORD), zpráva čeká na nastavení.";
    public const string EmailWaiting = "E-mail není nastaven (SMTP_HOST), zpráva čeká na nastavení.";
}

public sealed class SmtpOptions
{
    public string Host { get; set; } = "localhost";
    public int Port { get; set; } = 1026;
    public string From { get; set; } = "rtcareflow@mou.local";
    public string? UserName { get; set; }
    public string? Password { get; set; }
    public bool EnableSsl { get; set; }
}

public sealed class EmailOptions
{
    /// <summary>Base URL of the SPA, used for links in e-mails (series detail = {base}/series/{id}).</summary>
    public string LinkBaseUrl { get; set; } = "http://localhost:8080";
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
    public const string StepHandover = NotificationTypes.StepHandover;
    /// <summary>E-mail to the planning physicist when a course moves to another machine (same name as the notification).</summary>
    public const string MachineChanged = NotificationTypes.MachineChanged;
    /// <summary>One e-mail per user per day listing all their late steps (replaced per-step "DeadlineMissed" e-mails).</summary>
    public const string DailySummary = "DailySummary";
}

/// <summary>
/// Notification.Type values. The hand-over and machine-change e-mails use the same MessageType; late steps are e-mailed
/// as a DailySummary.
/// </summary>
public static class NotificationTypes
{
    public const string StepHandover = "StepHandover";
    public const string DeadlineMissed = "DeadlineMissed";
    /// <summary>A course's treatment machine changed; for the series' planning physicist.</summary>
    public const string MachineChanged = "MachineChanged";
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

/// <summary>An e-mail waiting in the outbox. Never contains a birth number.</summary>
public sealed record EmailMessage(
    string To,
    string ToName,
    string Subject,
    string Body,
    int? SeriesId,
    string? SeriesCode,
    string? Link,
    /// Used to send an e-mail only once (hand-over per step and assignee; daily summary per user and day).
    string DedupeKey);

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
