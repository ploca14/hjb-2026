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
/// Daily deadline check. Every late step (Open, DueDate &lt; Today) gets a "DeadlineMissed" in-app notification for its
/// assignee (once per step per day); every assignee who wants e-mail gets ONE summary e-mail listing all their late
/// steps (once per user per day), instead of one e-mail per step. Channels follow User.NotificationChannel.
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
            .Select(s => new { s.Id, s.Step, DueDate = s.DueDate!.Value, s.SeriesId, SeriesNumber = s.Series.Number, CourseNumber = (int?)s.Course!.Number, Assignee = s.Assignee! })
            .ToListAsync(ct);

        var notifications = 0;
        var emails = 0;
        foreach (var group in late.GroupBy(s => s.Assignee.Id))
        {
            var assignee = group.First().Assignee;
            var steps = group.OrderBy(s => s.DueDate).ThenBy(s => s.SeriesId).Select(s => new
            {
                s.Id, s.SeriesId, s.DueDate,
                StepName = WorkflowSteps.Get(s.Step).DisplayName,
                Code = s.CourseNumber is { } c ? $"C{s.SeriesNumber}.{c}" : $"C{s.SeriesNumber}",
                Days = today.DayNumber - s.DueDate.DayNumber,
            }).ToList();

            if (WorkflowNotifier.WantsInApp(assignee.NotificationChannel))
                foreach (var s in steps)
                {
                    var key = $"deadline:{s.Id}:{today:yyyy-MM-dd}";
                    if (await notifier.NotificationExistsAsync(key, TimeSpan.FromDays(1), ct)) continue;
                    notifier.AddNotification(new Notification
                    {
                        UserId = assignee.Id,
                        Type = NotificationTypes.DeadlineMissed,
                        Title = $"Zmeškaný termín – {s.StepName}, série {s.Code}",
                        Body = $"Krok „{s.StepName}“ u série {s.Code} měl být hotový {s.DueDate:d. M. yyyy} (zpoždění {DaysText(s.Days)}).",
                        SeriesId = s.SeriesId,
                        StepStateId = s.Id,
                        DedupeKey = key,
                    });
                    notifications++;
                }

            if (WorkflowNotifier.WantsEmail(assignee.NotificationChannel))
            {
                var key = $"daily-summary:{assignee.Id}:{today:yyyy-MM-dd}";
                if (await notifier.EmailAlreadyQueuedAsync(key, TimeSpan.FromDays(1), ct)) continue;
                // Like the other e-mails: step, series code, date and a link – no patient data.
                var lines = steps.Select(s =>
                    $"• {s.StepName}, série {s.Code} – termín {s.DueDate:d. M. yyyy}, zpoždění {DaysText(s.Days)}\n" +
                    $"  {WorkflowNotifier.SeriesLink(email.Value, s.SeriesId)}");
                var overview = $"{email.Value.LinkBaseUrl.TrimEnd('/')}/";
                notifier.AddEmail(new EmailMessage(
                    To: WorkflowNotifier.EmailAddress(assignee),
                    ToName: assignee.DisplayName,
                    Subject: $"RT-CareFlow: přehled zmeškaných termínů ({steps.Count}) – {today:d. M. yyyy}",
                    Body: $"Dobrý den,\n\nmáte {steps.Count} {StepsText(steps.Count)} po termínu:\n\n{string.Join("\n", lines)}\n\n" +
                          $"Přehled sérií: {overview}\n\nTato zpráva byla odeslána automaticky systémem RT-CareFlow.",
                    SeriesId: null, SeriesCode: null, Link: overview, DedupeKey: key),
                    OutboxMessageTypes.DailySummary, null, null);
                emails++;
            }
        }
        await db.SaveChangesAsync(ct);
        log.LogInformation("Deadline check: {Late} late steps, {Notifications} notifications, {Emails} summary e-mails",
            late.Count, notifications, emails);
        return new JobResultDto(Name, started, late.Count, notifications, emails);
    }

    private static string DaysText(int days) => $"{days} {(days == 1 ? "den" : days is > 1 and < 5 ? "dny" : "dní")}";
    private static string StepsText(int n) => n == 1 ? "krok" : n is > 1 and < 5 ? "kroky" : "kroků";
}

/// <summary>Runs the deadline check every day at Jobs:DeadlineCheckTime (local time).</summary>
public sealed class DeadlineCheckScheduler(IServiceScopeFactory scopes, IOptions<JobsOptions> options, TimeProvider time,
    ILogger<DeadlineCheckScheduler> log) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        var at = TimeOnly.TryParse(options.Value.DeadlineCheckTime, out var t) ? t : new TimeOnly(7, 0);
        // The app was down (or restarting) at 07:00: catch up once now. The job is idempotent per step/user and day
        // (dedupe keys on notifications and e-mails), so a restart after a normal 07:00 run adds nothing.
        if (TimeOnly.FromTimeSpan(time.GetLocalNow().TimeOfDay) >= at)
        {
            log.LogInformation("Deadline check: catching up on startup (after {At})", at);
            await RunOnceAsync(stoppingToken);
        }
        while (!stoppingToken.IsCancellationRequested)
        {
            var now = time.GetLocalNow();
            var next = new DateTimeOffset(now.Date + at.ToTimeSpan(), now.Offset);
            if (next <= now) next = next.AddDays(1);
            log.LogInformation("Next deadline check at {Next}", next);
            await Task.Delay(next - now, stoppingToken);
            await RunOnceAsync(stoppingToken);
        }
    }

    private async Task RunOnceAsync(CancellationToken ct)
    {
        try
        {
            using var scope = scopes.CreateScope();
            await scope.ServiceProvider.GetRequiredService<DeadlineCheckJob>().RunAsync(ct);
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            log.LogWarning("Deadline check failed: {Error}", ex.GetType().Name);
        }
    }
}
