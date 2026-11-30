using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using RtCareFlow.App.Data;
using RtCareFlow.App.Domain;

namespace RtCareFlow.App.Integrations;

/// <summary>
/// Turns workflow changes into OutboxMessage rows on the caller's AppDbContext (saved by the caller, same
/// transaction). ARIA: Physician → REST API, others → batch file. Hand-over to the new assignee, machine change to the
/// planning physicist: an in-app Notification row and/or an e-mail (OutboxChannel.Email), as the recipient's
/// User.NotificationChannel says.
/// </summary>
public sealed class WorkflowNotifier(AppDbContext db, IAppClock clock, IOptions<EmailOptions> email, IOptions<SmtpOptions> smtp) : IWorkflowNotifier
{
    public async Task StepAssignedAsync(StepAssignmentNotice notice, CancellationToken ct = default)
    {
        if (notice.AssigneeUserId is not { } assigneeId) return; // un-assignment: nothing to report
        if (notice.PreviousAssigneeUserId == assigneeId) return;

        var series = await LoadSeriesAsync(notice.SeriesId, ct);
        var assignee = await db.Users.Include(u => u.Role).FirstOrDefaultAsync(u => u.Id == assigneeId, ct);
        if (series is null || assignee is null) return;
        var def = WorkflowSteps.Get(notice.Step);
        var actorUserId = await db.Events.Where(e => e.Id == notice.EventId).Select(e => e.UserId).FirstOrDefaultAsync(ct);

        if (def.IsReportedToAria)
        {
            var message = new AssignmentNotice(
                Action: notice.Step.ToString(),
                Patient: new AssignmentPatient(series.Patient.BirthNumber, series.Patient.LastName, series.Patient.FirstName),
                Series: new AssignmentSeries(series.Id, series.Code),
                Courses: series.Courses.Where(c => c.IsActive).OrderBy(c => c.Number).Select(c => $"C{series.Number}.{c.Number}").ToList(),
                Worker: new AssignmentWorker(assignee.Id, assignee.ExternalId, assignee.DisplayName, assignee.Role.Name),
                ActionAt: DateTime.SpecifyKind(notice.OccurredAt, DateTimeKind.Utc),
                EventId: notice.EventId);
            db.OutboxMessages.Add(new OutboxMessage
            {
                Channel = assignee.Role.Name == RoleCodes.Physician ? OutboxChannel.AriaApi : OutboxChannel.AriaBatchFile,
                MessageType = OutboxMessageTypes.AssignmentNotice,
                Payload = OutboxJson.Serialize(message),
                Status = OutboxStatus.Pending,
                CreatedAt = clock.UtcNow,
                NextAttemptAt = clock.UtcNow,
                SeriesId = series.Id,
                EventId = notice.EventId,
            });
        }

        // Hand-over notification when someone else assigned the step (not a self-assignment).
        if (actorUserId != assigneeId)
            await AddHandoverAsync(series, notice.Step, assignee, actorUserId, notice.EventId, ct);
    }

    public async Task StepCompletedAsync(StepCompletionNotice notice, CancellationToken ct = default)
    {
        if (notice.NextStep is not { } next || notice.NextAssigneeUserId is not { } assigneeId) return;
        if (assigneeId == notice.CompletedByUserId) return;
        var series = await LoadSeriesAsync(notice.SeriesId, ct);
        var assignee = await db.Users.Include(u => u.Role).FirstOrDefaultAsync(u => u.Id == assigneeId, ct);
        if (series is null || assignee is null) return;
        await AddHandoverAsync(series, next, assignee, notice.CompletedByUserId, notice.EventId, ct);
    }

    /// <summary>
    /// Recipient: the assignee of the series' Planning step; if nobody is assigned there, whoever completed it. No
    /// planner at all → nobody (the plan isn't being made yet; whoever takes Planning sees the new machine). Never the
    /// person who made the change. Patient name and birth number stay out of the text (series/course code + link only).
    /// </summary>
    public async Task CourseMachineChangedAsync(CourseMachineChangeNotice notice, CancellationToken ct = default)
    {
        if (notice.PreviousMachineId == notice.MachineId) return;
        var planning = await db.StepStates.Where(s => s.SeriesId == notice.SeriesId && s.Step == WorkflowStep.Planning)
            .Select(s => new { s.Id, s.AssigneeUserId, s.CompletedByUserId }).FirstOrDefaultAsync(ct);
        if ((planning?.AssigneeUserId ?? planning?.CompletedByUserId) is not { } recipientId) return;
        if (recipientId == notice.ChangedByUserId) return;

        var recipient = await db.Users.FirstOrDefaultAsync(u => u.Id == recipientId && u.IsActive, ct);
        var series = await LoadSeriesAsync(notice.SeriesId, ct);
        var course = series?.Courses.FirstOrDefault(c => c.Id == notice.CourseId);
        if (recipient is null || series is null || course is null) return;

        var ids = new[] { notice.PreviousMachineId, notice.MachineId }.OfType<int>().ToList();
        var names = await db.Machines.Where(m => ids.Contains(m.Id)).ToDictionaryAsync(m => m.Id, m => m.Name, ct);
        string? Name(int? id) => id is { } v ? names.GetValueOrDefault(v, "?") : null;
        var actor = notice.ChangedByUserId is { } aid
            ? await db.Users.Where(u => u.Id == aid).Select(u => u.LastName + " " + u.FirstName).FirstOrDefaultAsync(ct)
            : null;

        var courseCode = $"C{series.Number}.{course.Number}";
        var text = MachineChangeText(courseCode, Name(notice.PreviousMachineId), Name(notice.MachineId), actor?.Trim(), notice.Reason);
        var title = $"Změna přístroje – kurz {courseCode}";
        var key = $"machine:{course.Id}:{notice.EventId}";

        if (WantsInApp(recipient.NotificationChannel))
            AddNotification(new Notification
            {
                UserId = recipient.Id,
                Type = NotificationTypes.MachineChanged,
                Title = title,
                Body = text,
                SeriesId = series.Id,
                StepStateId = planning!.Id,
                EventId = notice.EventId,
                DedupeKey = key,
            });

        if (!WantsEmail(recipient.NotificationChannel)) return;
        var link = SeriesLink(email.Value, series.Id);
        AddEmail(new EmailMessage(
            To: EmailAddress(recipient),
            ToName: recipient.DisplayName,
            Subject: $"RT-CareFlow: změna přístroje – kurz {courseCode}",
            Body: $"Dobrý den,\n\n{text}\nDetail série: {link}\n\nTato zpráva byla odeslána automaticky systémem RT-CareFlow.",
            SeriesId: series.Id, SeriesCode: series.Code, Link: link, DedupeKey: key),
            OutboxMessageTypes.MachineChanged, series.Id, notice.EventId);
    }

    public const int MaxReasonInText = 300;

    /// <summary>„Kurz C1.1 přesunut z LU1 na LU3. Změnil(a) Nová Eva. Důvod: porucha.“ (also set / cleared).</summary>
    public static string MachineChangeText(string courseCode, string? from, string? to, string? actor, string? reason)
    {
        var text = (from, to) switch
        {
            (null, { } t) => $"Kurz {courseCode} má nově přístroj {t}.",
            ({ } f, null) => $"Kurz {courseCode} už nemá přístroj (byl {f}).",
            _ => $"Kurz {courseCode} přesunut z {from} na {to}.",
        };
        if (!string.IsNullOrWhiteSpace(actor)) text += $" Změnil(a) {actor}.";
        if (!string.IsNullOrWhiteSpace(reason))
        {
            var r = reason.Trim();
            text += $" Důvod: {(r.Length > MaxReasonInText ? r[..MaxReasonInText] + "…" : r)}";
        }
        return text;
    }

    private Task<Series?> LoadSeriesAsync(int seriesId, CancellationToken ct) =>
        db.Series.Include(s => s.Patient).Include(s => s.Courses).FirstOrDefaultAsync(s => s.Id == seriesId, ct);

    private async Task AddHandoverAsync(Series series, WorkflowStep step, User assignee, int? fromUserId, long eventId, CancellationToken ct)
    {
        // A completion with nextAssignee also produces a StepAssigned: notify once, not twice.
        var key = $"handover:{series.Id}:{step}:{assignee.Id}";
        var window = TimeSpan.FromMinutes(5);
        if (await NotificationExistsAsync(key, window, ct) || await EmailAlreadyQueuedAsync(key, window, ct)) return;

        var from = fromUserId is { } id ? await db.Users.Where(u => u.Id == id).Select(u => u.LastName + " " + u.FirstName).FirstOrDefaultAsync(ct) : null;
        var stepName = WorkflowSteps.Get(step).DisplayName;
        var stepStateId = await db.StepStates.Where(s => s.SeriesId == series.Id && s.Step == step && s.Status == StepStatus.Open)
            .Select(s => (int?)s.Id).FirstOrDefaultAsync(ct);
        if (WantsInApp(assignee.NotificationChannel))
            AddNotification(new Notification
            {
                UserId = assignee.Id,
                Type = NotificationTypes.StepHandover,
                Title = $"Předání – {stepName}, série {series.Code}",
                Body = from is null
                    ? $"Byl vám přidělen krok „{stepName}“ u série {series.Code}."
                    : $"{from.Trim()} vám předal(a) krok „{stepName}“ u série {series.Code}.",
                SeriesId = series.Id,
                StepStateId = stepStateId,
                EventId = eventId,
                DedupeKey = key,
            });

        if (!WantsEmail(assignee.NotificationChannel)) return;
        var link = SeriesLink(email.Value, series.Id);
        AddEmail(new EmailMessage(
            To: EmailAddress(assignee),
            ToName: assignee.DisplayName,
            Subject: $"RT-CareFlow: předání – {stepName}, série {series.Code}",
            Body: $"Dobrý den,\n\n{(from is null ? "byl vám přidělen" : $"{from.Trim()} vám předal(a)")} krok „{stepName}“ u série {series.Code}.\n" +
                  $"Detail série: {link}\n\nTato zpráva byla odeslána automaticky systémem RT-CareFlow.",
            SeriesId: series.Id, SeriesCode: series.Code, Link: link, DedupeKey: key),
            OutboxMessageTypes.StepHandover, series.Id, eventId);
    }

    internal async Task<bool> NotificationExistsAsync(string key, TimeSpan window, CancellationToken ct)
    {
        if (db.Notifications.Local.Any(n => n.DedupeKey == key)) return true;
        var since = clock.UtcNow - window;
        return await db.Notifications.AnyAsync(n => n.DedupeKey == key && n.CreatedAt >= since, ct);
    }

    /// <summary>True when an e-mail with this dedupe key was queued within the window (also unsaved ones).</summary>
    internal async Task<bool> EmailAlreadyQueuedAsync(string key, TimeSpan window, CancellationToken ct)
    {
        var needle = $"\"dedupeKey\":\"{key}\"";
        if (db.OutboxMessages.Local.Any(m => m.Channel == OutboxChannel.Email && m.Payload.Contains(needle))) return true;
        var since = clock.UtcNow - window;
        return await db.OutboxMessages.AnyAsync(m => m.Channel == OutboxChannel.Email && m.CreatedAt >= since && m.Payload.Contains(needle), ct);
    }

    public static bool WantsInApp(NotificationChannel c) => c is NotificationChannel.Both or NotificationChannel.InApp;
    public static bool WantsEmail(NotificationChannel c) => c is NotificationChannel.Both or NotificationChannel.Email;

    internal void AddNotification(Notification n)
    {
        n.CreatedAt = clock.UtcNow;
        db.Notifications.Add(n);
    }

    /// <summary>No SMTP host configured = e-mail is off: nothing is queued, the in-app notification is the only channel.</summary>
    internal void AddEmail(EmailMessage mail, string type, int? seriesId, long? eventId)
    {
        if (!ChannelAvailability.EmailConfigured(smtp.Value)) return;
        db.OutboxMessages.Add(new OutboxMessage
        {
            Channel = OutboxChannel.Email,
            MessageType = type,
            Payload = OutboxJson.Serialize(mail),
            Status = OutboxStatus.Pending,
            CreatedAt = clock.UtcNow,
            NextAttemptAt = clock.UtcNow,
            SeriesId = seriesId,
            EventId = eventId,
        });
    }

    public static string EmailAddress(User u) =>
        !string.IsNullOrWhiteSpace(u.Email) ? u.Email! : $"{(string.IsNullOrWhiteSpace(u.UserName) ? "user" + u.Id : u.UserName)}@rtcareflow.local";

    public static string SeriesLink(EmailOptions o, int seriesId) => $"{o.LinkBaseUrl.TrimEnd('/')}/series/{seriesId}";
}
