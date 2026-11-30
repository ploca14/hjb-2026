using System.Net;
using System.Net.Mail;
using System.Text;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using RtCareFlow.App.Data;
using RtCareFlow.App.Domain;
using RtCareFlow.App.Integrations.Aria;

namespace RtCareFlow.App.Integrations;

public interface IEmailSender
{
    Task SendAsync(EmailMessage mail, CancellationToken ct = default);
}

public sealed class SmtpEmailSender(IOptions<SmtpOptions> options) : IEmailSender
{
    public async Task SendAsync(EmailMessage mail, CancellationToken ct = default)
    {
        var o = options.Value;
        using var client = new SmtpClient(o.Host, o.Port) { EnableSsl = o.EnableSsl, DeliveryMethod = SmtpDeliveryMethod.Network };
        if (!string.IsNullOrEmpty(o.UserName)) client.Credentials = new NetworkCredential(o.UserName, o.Password);
        using var message = new MailMessage(new MailAddress(o.From, "RT-CareFlow"), new MailAddress(mail.To, mail.ToName))
        {
            Subject = mail.Subject,
            Body = mail.Body,
            BodyEncoding = Encoding.UTF8,
            SubjectEncoding = Encoding.UTF8,
        };
        await client.SendMailAsync(message, ct);
    }
}

/// <summary>Writes a physicist assignment as one CSV file into Aria:BatchFolder (CONTRACTS.md § 6).</summary>
public sealed class AriaBatchFileWriter(IOptions<AriaOptions> options)
{
    public const string Header = "Action;PatientId;LastName;FirstName;SeriesCode;CourseCodes;WorkerId;WorkerName;WorkerRole;ActionAt;SentAt";

    public async Task<string> WriteAsync(AssignmentNotice n, long outboxId, DateTime sentAt, CancellationToken ct = default)
    {
        var folder = options.Value.BatchFolder;
        Directory.CreateDirectory(folder);
        var path = Path.Combine(folder, $"rtcf-assignment-{sentAt:yyyyMMddHHmmss}-{outboxId}.csv");
        var row = string.Join(';',
            n.Action, n.Patient.BirthNumber, Clean(n.Patient.LastName), Clean(n.Patient.FirstName), n.Series.Code,
            string.Join(',', n.Courses), Clean(n.Worker.ExternalId ?? $"RTCF{n.Worker.UserId}"), Clean(n.Worker.Name), n.Worker.Role,
            n.ActionAt.ToString("yyyy-MM-ddTHH:mm:ssZ"), sentAt.ToString("yyyy-MM-ddTHH:mm:ssZ"));
        var tmp = path + ".tmp";
        await File.WriteAllTextAsync(tmp, Header + "\r\n" + row + "\r\n", new UTF8Encoding(false), ct);
        File.Move(tmp, path, overwrite: true);
        return path;
    }

    private static string Clean(string s) => s.Replace(';', ',').Replace('\n', ' ').Replace('\r', ' ');
}

/// <summary>Delivers one outbox message through its channel. Throws on failure.</summary>
public sealed class OutboxDispatcher(IAriaGateway aria, AriaBatchFileWriter batch, IEmailSender email)
{
    public async Task DispatchAsync(OutboxMessage m, DateTime now, CancellationToken ct)
    {
        switch (m.Channel)
        {
            case OutboxChannel.AriaApi:
            {
                var n = OutboxJson.Deserialize<AssignmentNotice>(m.Payload);
                var courses = n.Courses.Count > 0 ? "/" + string.Join(",", n.Courses) : "";
                var comment = $"RT-CareFlow {n.Action} {n.Series.Code}{courses} at {n.ActionAt:yyyy-MM-ddTHH:mm:ssZ}, sent {now:yyyy-MM-ddTHH:mm:ssZ}";
                if (!string.IsNullOrWhiteSpace(n.Worker.Name))
                    comment += $", worker {n.Worker.Name.Trim()}";
                await aria.UpdateDoctorAssignedToPatientAsync(n.Patient.BirthNumber, DoctorId(n.Worker),
                    isOncologist: n.Worker.Role == RoleCodes.Physician, isPrimary: true, comment, ct);
                break;
            }
            case OutboxChannel.AriaBatchFile:
                await batch.WriteAsync(OutboxJson.Deserialize<AssignmentNotice>(m.Payload), m.Id, now, ct);
                break;
            case OutboxChannel.Email:
                await email.SendAsync(OutboxJson.Deserialize<EmailMessage>(m.Payload), ct);
                break;
            default:
                throw new InvalidOperationException($"Unknown channel {m.Channel}");
        }
    }

    /// <summary>User.ExternalId (≤16 chars for ARIA) or "RTCF{userId}".</summary>
    public static string DoctorId(AssignmentWorker w) => string.IsNullOrWhiteSpace(w.ExternalId) ? $"RTCF{w.UserId}" : w.ExternalId.Trim();
}

/// <summary>Processes due outbox messages (one batch).</summary>
public sealed class OutboxProcessor(AppDbContext db, OutboxDispatcher dispatcher, IOptions<OutboxOptions> options,
    TimeProvider time, ILogger<OutboxProcessor> log, IOptions<AriaOptions> aria, IOptions<SmtpOptions> smtp)
{
    public async Task<int> ProcessDueAsync(int max = 20, CancellationToken ct = default)
    {
        var now = time.GetUtcNow().UtcDateTime;
        // A channel without settings is skipped: its messages stay Pending with a note, nothing counts as a failed attempt.
        var ariaOff = !ChannelAvailability.AriaConfigured(aria.Value);
        var emailOff = !ChannelAvailability.EmailConfigured(smtp.Value);
        if (ariaOff) await MarkWaitingAsync(OutboxChannel.AriaApi, ChannelAvailability.AriaWaiting, ct);
        if (emailOff) await MarkWaitingAsync(OutboxChannel.Email, ChannelAvailability.EmailWaiting, ct);
        var due = await db.OutboxMessages
            .Where(m => !(ariaOff && m.Channel == OutboxChannel.AriaApi) && !(emailOff && m.Channel == OutboxChannel.Email))
            .Where(m => (m.Status == OutboxStatus.Pending || m.Status == OutboxStatus.Failed) && (m.NextAttemptAt == null || m.NextAttemptAt <= now))
            // A soft-deleted series sends nothing: its unsent messages wait (and go out if the series is restored).
            .Where(m => m.SeriesId == null || !db.Series.Any(s => s.Id == m.SeriesId && s.IsDeleted))
            .OrderBy(m => m.Id).Take(max).ToListAsync(ct);
        foreach (var m in due)
        {
            var sendTime = time.GetUtcNow().UtcDateTime;
            try
            {
                await dispatcher.DispatchAsync(m, sendTime, ct);
                m.Status = OutboxStatus.Sent;
                m.SentAt = sendTime;
                m.NextAttemptAt = null;
                m.LastError = null;
                log.LogInformation("Outbox {Id} ({Channel}/{Type}) sent", m.Id, m.Channel, m.MessageType);
            }
            catch (Exception ex) when (ex is not OperationCanceledException || !ct.IsCancellationRequested)
            {
                // AriaException texts come from ARIA; others: type + message (SMTP/IO, no patient data).
                var error = ex is AriaException ? ex.Message : $"{ex.GetType().Name}: {ex.Message}";
                // "Failure sending mail." says nothing: the cause (e.g. an untrusted SMTP certificate) is the inner exception.
                for (var inner = ex is System.Net.Mail.SmtpException ? ex.InnerException : null; inner is not null; inner = inner.InnerException)
                    error += $" → {inner.GetType().Name}: {inner.Message}";
                OutboxBackoff.Fail(m, error, sendTime, options.Value);
                log.LogWarning("Outbox {Id} ({Channel}) attempt {Attempt} failed → {Status}", m.Id, m.Channel, m.Attempts, m.Status);
            }
            await db.SaveChangesAsync(ct);
        }
        return due.Count;
    }

    private Task MarkWaitingAsync(OutboxChannel channel, string note, CancellationToken ct) =>
        db.OutboxMessages
            .Where(m => m.Channel == channel && m.Status == OutboxStatus.Pending && (m.LastError == null || m.LastError != note))
            .ExecuteUpdateAsync(s => s.SetProperty(m => m.LastError, note), ct);
}

public sealed class OutboxSenderService(IServiceScopeFactory scopes, IOptions<OutboxOptions> options, ILogger<OutboxSenderService> log)
    : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        var delay = TimeSpan.FromSeconds(Math.Max(0.5, options.Value.PollSeconds));
        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                using var scope = scopes.CreateScope();
                await scope.ServiceProvider.GetRequiredService<OutboxProcessor>().ProcessDueAsync(ct: stoppingToken);
            }
            catch (Exception ex) when (ex is not OperationCanceledException)
            {
                log.LogWarning("Outbox loop error: {Error}", ex.GetType().Name);
            }
            await Task.Delay(delay, stoppingToken);
        }
    }
}
