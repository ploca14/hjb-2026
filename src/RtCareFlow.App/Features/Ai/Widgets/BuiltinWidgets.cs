namespace RtCareFlow.App.Features.Ai.Widgets;

public sealed record BuiltinWidget(string Key, string Title, string Explanation, string Sql, string Template);

/// <summary>
/// The views every user's dashboard starts with. They are ordinary widgets (SQL over the <c>widgets</c> views and a
/// Scriban template), written by hand, so they go through the same guard, runner and sanitizer as Gemini's.
/// </summary>
public static class BuiltinWidgets
{
    private const string Today = "CAST(SESSION_CONTEXT(N'Today') AS date)";

    private const string LatePill =
        """<span class="inline-flex shrink-0 items-center rounded-sm bg-warn-bg px-1.5 py-0.5 text-caption font-medium text-warn tabular-nums">{{ r.DaysLate }} d po termínu</span>""";

    public static readonly IReadOnlyList<BuiltinWidget> All =
    [
        new("my-work", "Moje otevřené kroky",
            "Kroky přidělené mně, které ještě nejsou hotové, seřazené podle termínu.",
            """
            SELECT TOP 50 SeriesId, PatientName, SeriesCode, StepDisplayName, DueDate, IsLate, DaysLate
            FROM widgets.SeriesSteps
            WHERE IsAssignedToMe = 1 AND Status = 'Open' AND IsArchived = 0
            ORDER BY CASE WHEN DueDate IS NULL THEN 1 ELSE 0 END, DueDate, PatientName
            """,
            $$$"""
            {{ if row_count == 0 }}<p class="m-0 text-small text-muted">Nemáte přidělený žádný otevřený krok.</p>{{ else }}
            <ul class="m-0 flex list-none flex-col p-0">{{ for r in rows }}
            <li class="flex items-center gap-3 border-b border-line py-2 text-small last:border-0">
            <div class="flex min-w-0 flex-1 flex-col"><a href="/series/{{ r.SeriesId }}" class="truncate font-medium text-ink hover:underline">{{ r.PatientName }} · {{ r.SeriesCode }}</a><span class="text-muted">{{ r.StepDisplayName }}</span></div>
            {{ if r.IsLate }}{{{LatePill}}}{{ else if r.DueDate }}<span class="shrink-0 tabular-nums text-ink-2">{{ format_date r.DueDate }}</span>{{ else }}<span class="shrink-0 text-muted">bez termínu</span>{{ end }}
            </li>{{ end }}</ul>{{ end }}
            """),

        new("waiting", "Čeká na převzetí",
            "Série, kde je teď na řadě krok mé role a nikdo ho zatím nepřevzal.",
            """
            SELECT TOP 50 a.SeriesId, a.PatientName, a.SeriesCode, a.CurrentStepDisplayName AS Step,
                   a.CurrentStepDueDate AS DueDate, a.StartDate
            FROM widgets.ActiveSeries a
            WHERE a.IsArchived = 0 AND a.CurrentAssigneeUserId IS NULL
              AND a.CurrentStepResponsibleRole = (SELECT TOP 1 RoleCode FROM widgets.Staff WHERE IsMe = 1)
            ORDER BY CASE WHEN a.CurrentStepDueDate IS NULL THEN 1 ELSE 0 END, a.CurrentStepDueDate, a.StartDate
            """,
            """
            {{ if row_count == 0 }}<p class="m-0 text-small text-muted">Nic nečeká na převzetí.</p>{{ else }}
            <table class="w-full border-collapse text-small"><thead><tr class="border-b border-line text-left text-caption text-muted">
            <th class="py-1.5 pr-3 font-medium">Pacient</th><th class="py-1.5 pr-3 font-medium">Krok</th><th class="py-1.5 pr-3 text-right font-medium">Termín</th><th class="py-1.5 text-right font-medium">Zahájení</th></tr></thead>
            <tbody>{{ for r in rows }}<tr class="border-b border-line last:border-0">
            <td class="py-1.5 pr-3"><a href="/series/{{ r.SeriesId }}" class="text-ink hover:underline">{{ r.PatientName }}</a> <span class="text-muted">{{ r.SeriesCode }}</span></td>
            <td class="py-1.5 pr-3 text-ink-2">{{ r.Step }}</td>
            <td class="py-1.5 pr-3 text-right whitespace-nowrap tabular-nums {{ if r.DueDate && r.DueDate < today }}text-warn{{ else }}text-ink-2{{ end }}">{{ format_date r.DueDate }}</td>
            <td class="py-1.5 text-right whitespace-nowrap tabular-nums text-ink-2">{{ format_date r.StartDate }}</td></tr>{{ end }}</tbody></table>{{ end }}
            """),

        new("week", "Příštích 7 dní",
            "Plánovaná data aktivních sérií od dneška na týden dopředu: konturace, zadání do R&V a zahájení.",
            $"""
            WITH e AS (
                SELECT SeriesId, PatientName, SeriesCode, ContouringDate AS Day, 1 AS K, N'Konturace' AS Kind
                FROM widgets.ActiveSeries WHERE IsArchived = 0 AND ContouringDate BETWEEN {Today} AND DATEADD(day, 6, {Today})
                UNION ALL
                SELECT SeriesId, PatientName, SeriesCode, RecordAndVerifyDate, 2, N'Zadání do R&V'
                FROM widgets.ActiveSeries WHERE IsArchived = 0 AND RecordAndVerifyDate BETWEEN {Today} AND DATEADD(day, 6, {Today})
                UNION ALL
                SELECT SeriesId, PatientName, SeriesCode, StartDate, 3, N'Zahájení'
                FROM widgets.ActiveSeries WHERE IsArchived = 0 AND StartDate BETWEEN {Today} AND DATEADD(day, 6, {Today})
            )
            SELECT TOP 300 SeriesId, PatientName, SeriesCode, Day, Kind, COUNT(*) OVER (PARTITION BY Day) AS DayCount
            FROM e ORDER BY Day, K, PatientName
            """,
            """
            {{ if row_count == 0 }}<p class="m-0 text-small text-muted">Na příštích 7 dní není nic naplánované.</p>{{ else }}
            <ui-tabs default-value="{{ rows[0].Day }}" class="block">
            <ui-tabs-list aria-label="Dny" class="flex flex-wrap gap-1">{{ prev = "" }}{{ for r in rows }}{{ if r.Day != prev }}{{ prev = r.Day }}<ui-tabs-tab value="{{ r.Day }}"><button type="button">{{ format_day r.Day }} <span class="tabular-nums text-muted">{{ r.DayCount }}</span></button></ui-tabs-tab>{{ end }}{{ end }}</ui-tabs-list>
            {{ prev = "" }}{{ for r in rows }}{{ if r.Day != prev }}{{ if prev != "" }}</ul></ui-tabs-panel>{{ end }}{{ prev = r.Day }}<ui-tabs-panel value="{{ r.Day }}" class="block pt-2"><ul class="m-0 flex list-none flex-col p-0">{{ end }}
            <li class="flex items-baseline gap-3 border-b border-line py-1.5 text-small last:border-0"><span class="w-28 shrink-0 text-ink-2">{{ r.Kind }}</span><a href="/series/{{ r.SeriesId }}" class="min-w-0 truncate text-ink hover:underline">{{ r.PatientName }}</a><span class="ml-auto shrink-0 tabular-nums text-muted">{{ r.SeriesCode }}</span></li>
            {{ end }}</ul></ui-tabs-panel></ui-tabs>{{ end }}
            """),

        new("late-by-step", "Po termínu podle kroku",
            "Počet aktivních sérií, které mají otevřený krok po termínu, podle kroku.",
            """
            SELECT StepDisplayName AS Label, COUNT(DISTINCT SeriesId) AS N
            FROM widgets.SeriesSteps
            WHERE IsLate = 1 AND IsArchived = 0
            GROUP BY StepDisplayName, StepOrder
            ORDER BY StepOrder
            """,
            """
            {{ if row_count == 0 }}<p class="m-0 text-small text-muted">Žádný krok není po termínu.</p>{{ else }}
            {{ max = 0 }}{{ for r in rows }}{{ if r.N > max; max = r.N; end }}{{ end }}
            <div class="flex flex-col gap-2">{{ for r in rows }}<div class="grid grid-cols-[minmax(0,10rem)_1fr_3rem] items-center gap-3 text-small"><span class="text-ink-2">{{ r.Label }}</span><div class="h-2.5 rounded-sm bg-subtle"><div class="h-full rounded-sm bg-warn" style="width: {{ r.N * 100.0 / max | math.round 1 }}%"></div></div><span class="text-right tabular-nums text-ink">{{ r.N }}</span></div>{{ end }}</div>{{ end }}
            """),
    ];

    public static BuiltinWidget? Find(string key) => All.FirstOrDefault(w => w.Key == key);
}
