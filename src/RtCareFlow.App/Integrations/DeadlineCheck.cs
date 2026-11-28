using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using RtCareFlow.App.Data;
using RtCareFlow.App.Domain;

namespace RtCareFlow.App.Integrations;

public sealed class JobsOptions
{
    public bool Enabled { get; set; } = true;
    /// <summary>Local time of the daily deadline check.</summary>
    public string DeadlineCheckTime { get; set; } = "07:00";
}

/// <summary>
/// For every late step (Open, DueDate &lt; Today), once per step per day: a "DeadlineMissed" in-app notification and
/// e-mail to the assignee.
/// </summary>
public sealed class DeadlineCheckJob(AppDbContext db, IAppClock clock, IOptions<EmailOptions> email, WorkflowNotifier notifier,
    ILogger<DeadlineCheckJob> log)
{
    public const string Name = "deadline-check";

    public async Task<JobResultDto> RunAsync(CancellationToken ct = default)
    {
        var started = clock.UtcNow;
        var today = clock.Today;
        var late = await db.StepStates
            .Where(s => s.Status == StepStatus.Open && s.DueDate != null && s.DueDate < today && s.AssigneeUserId != null
                        && !s.Series.IsArchived && !s.Series.IsDeleted)
            .Select(s => new { s.Id, s.Step, s.DueDate, s.SeriesId, SeriesNumber = s.Series.Number, CourseNumber = (int?)s.Course!.Number, Assignee = s.Assignee! })
            .ToListAsync(ct);

        var created = 0;
        foreach (var s in late)
        {
            var key = $"deadline:{s.Id}:{today:yyyy-MM-dd}";
            if (await notifier.NotificationExistsAsync(key, TimeSpan.FromDays(1), ct)) continue;
            var stepName = WorkflowSteps.Get(s.Step).DisplayName;
            var code = s.CourseNumber is { } c ? $"C{s.SeriesNumber}.{c}" : $"C{s.SeriesNumber}";
            var days = today.DayNumber - s.DueDate!.Value.DayNumber;
            notifier.AddNotification(new Notification
            {
                UserId = s.Assignee.Id,
                Type = NotificationTypes.DeadlineMissed,
                Title = $"Zmeškaný termín – {stepName}, série {code}",
                Body = $"Krok „{stepName}“ u série {code} měl být hotový {s.DueDate:d. M. yyyy} " +
                       $"(zpoždění {days} {(days == 1 ? "den" : days < 5 ? "dny" : "dní")}).",
                SeriesId = s.SeriesId,
                StepStateId = s.Id,
                DedupeKey = key,
            });
            var link = WorkflowNotifier.SeriesLink(email.Value, s.SeriesId);
            notifier.AddEmail(new EmailMessage(
                To: WorkflowNotifier.EmailAddress(s.Assignee),
                ToName: s.Assignee.DisplayName,
                Subject: $"RT-CareFlow: zmeškaný termín – {stepName}, série {code}",
                Body: $"Dobrý den,\n\nkrok „{stepName}“ u série {code} měl být hotový {s.DueDate:d. M. yyyy} " +
                      $"(zpoždění {days} {(days == 1 ? "den" : days < 5 ? "dny" : "dní")}).\nDetail série: {link}\n\n" +
                      "Tato zpráva byla odeslána automaticky systémem RT-CareFlow.",
                SeriesId: s.SeriesId, SeriesCode: code, Link: link, DedupeKey: key),
                OutboxMessageTypes.DeadlineMissed, s.SeriesId, null);
            created++;
        }
        await db.SaveChangesAsync(ct);
        log.LogInformation("Deadline check: {Late} late steps, {Created} notified (in-app + e-mail)", late.Count, created);
        return new JobResultDto(Name, started, created);
    }
}

/// <summary>Runs the deadline check every day at Jobs:DeadlineCheckTime (local time).</summary>
public sealed class DeadlineCheckScheduler(IServiceScopeFactory scopes, IOptions<JobsOptions> options, TimeProvider time,
    ILogger<DeadlineCheckScheduler> log) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        var at = TimeOnly.TryParse(options.Value.DeadlineCheckTime, out var t) ? t : new TimeOnly(7, 0);
        while (!stoppingToken.IsCancellationRequested)
        {
            var now = time.GetLocalNow();
            var next = new DateTimeOffset(now.Date + at.ToTimeSpan(), now.Offset);
            if (next <= now) next = next.AddDays(1);
            log.LogInformation("Next deadline check at {Next}", next);
            await Task.Delay(next - now, stoppingToken);
            try
            {
                using var scope = scopes.CreateScope();
                await scope.ServiceProvider.GetRequiredService<DeadlineCheckJob>().RunAsync(stoppingToken);
            }
            catch (Exception ex) when (ex is not OperationCanceledException)
            {
                log.LogWarning("Deadline check failed: {Error}", ex.GetType().Name);
            }
        }
    }
}
