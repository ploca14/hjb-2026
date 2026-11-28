using RtCareFlow.App.Features.Ai.Widgets;

namespace RtCareFlow.Tests;

/// <summary>The AI widget builder's SQL guard and HTML renderer (no database needed).</summary>
public class AiWidgetTests
{
    [Theory]
    [InlineData("SELECT COUNT(*) AS Pocet FROM widgets.ActiveSeries WHERE IsArchived = 0")]
    [InlineData("SELECT StepDisplayName, COUNT(DISTINCT SeriesId) AS N FROM widgets.SeriesSteps WHERE IsLate = 1 GROUP BY StepDisplayName ORDER BY N DESC")]
    [InlineData("WITH x AS (SELECT SeriesId FROM widgets.SeriesSteps WHERE IsLate = 1) SELECT COUNT(*) FROM x")]
    [InlineData("SELECT a.PatientName FROM widgets.ActiveSeries a JOIN widgets.Courses c ON c.SeriesId = a.SeriesId WHERE CAST(SESSION_CONTEXT(N'Today') AS date) > a.StartDate;")]
    public void Guard_allows_a_select_over_widget_views(string sql) => Assert.Null(WidgetSqlGuard.Validate(sql));

    [Theory]
    [InlineData("DELETE FROM widgets.ActiveSeries")]
    [InlineData("SELECT 1; SELECT 2")]
    [InlineData("SELECT * FROM dbo.Users")]
    [InlineData("SELECT * FROM Users")]
    [InlineData("SELECT * FROM RtCareFlow.widgets.ActiveSeries")]
    [InlineData("SELECT * INTO #t FROM widgets.ActiveSeries")]
    [InlineData("SELECT COUNT(*) FROM widgets.ActiveSeries WHERE StartDate < GETDATE()")]
    [InlineData("SELECT CURRENT_TIMESTAMP")]
    [InlineData("SELECT * FROM OPENROWSET('SQLNCLI', 'x', 'SELECT 1')")]
    [InlineData("EXEC sp_who")]
    [InlineData("SELECT dbo.fn_secret() FROM widgets.ActiveSeries")]
    [InlineData("SELEC broken")]
    public void Guard_refuses_everything_else(string sql) => Assert.NotNull(WidgetSqlGuard.Validate(sql));

    private static WidgetQueryResult Result(params Dictionary<string, object?>[] rows) =>
        new([new WidgetColumn("Name", "text"), new WidgetColumn("N", "number")], rows, false);

    private static Dictionary<string, object?> Row(string name, int n) => new() { ["Name"] = name, ["N"] = n };

    private static readonly DateOnly Today = new(2026, 9, 14);

    [Fact]
    public void Renderer_encodes_data_and_keeps_ui_components_and_svg()
    {
        var html = WidgetRenderer.Render(
            """
            <ui-tabs default-value="a" class="block"><ui-tab-list><ui-tab value="a">A</ui-tab></ui-tab-list></ui-tabs>
            <svg viewBox="0 0 10 10"><rect x="0" y="0" width="5" height="10" class="fill-warn"></rect></svg>
            {{ for r in rows }}<p aria-label="x">{{ r.Name }}: {{ r.N }}</p>{{ end }}
            <script>alert(1)</script><a href="https://example.com">x</a><div onclick="alert(1)">y</div>
            """,
            Result(Row("<b>Novák</b>", 3)), Today, "fyzik");

        Assert.Contains("<ui-tabs", html);
        Assert.Contains("default-value=\"a\"", html);
        Assert.Contains("viewBox", html, StringComparison.OrdinalIgnoreCase);
        Assert.Contains("<rect", html);
        Assert.Contains("&lt;b&gt;Novák&lt;/b&gt;: 3", html);
        Assert.Contains("aria-label", html);
        Assert.DoesNotContain("<script", html);
        Assert.DoesNotContain("onclick", html);
        Assert.DoesNotContain("example.com", html);
    }

    [Fact]
    public void Renderer_keeps_only_links_to_a_series_detail()
    {
        var html = WidgetRenderer.Render(
            """<a href="/series/12" target="_blank">ok</a><a href="https://evil.example">x</a><a href="/admin/users">y</a><a href="javascript:alert(1)">z</a>""",
            Result(), Today, "x");
        Assert.Contains("href=\"/series/12\"", html);
        Assert.DoesNotContain("evil", html);
        Assert.DoesNotContain("/admin", html);
        Assert.DoesNotContain("javascript", html);
        Assert.DoesNotContain("target", html);
    }

    [Fact]
    public void Builtin_widgets_pass_the_guard() =>
        Assert.All(BuiltinWidgets.All, w => Assert.Null(WidgetSqlGuard.Validate(w.Sql)));

    [Fact]
    public void Renderer_reports_unknown_variables() =>
        Assert.Throws<WidgetTemplateException>(() =>
            WidgetRenderer.Render("{{ for r in rows }}{{ r.Missing }}{{ end }}", Result(Row("a", 1)), Today, "x"));

    [Fact]
    public void Renderer_formats_czech_dates_and_numbers()
    {
        var html = WidgetRenderer.Render("{{ format_date today }} {{ format_number 1234.5 1 }}", Result(), Today, "x");
        Assert.Contains("14. 9. 2026", html);
        Assert.Contains("234,5", html);
    }
}
