using System.Security.Claims;
using System.Text;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using RtCareFlow.App.Auth;

namespace RtCareFlow.App.Features.Ai.Widgets;

public sealed record TryWidgetRequest(string Sql, string Template);
public sealed record TryWidgetResponse(bool Ok, string? Error, IReadOnlyList<WidgetColumn> Columns, int RowCount,
    IReadOnlyList<Dictionary<string, object?>> SampleRows, bool Truncated, string? Html);
public sealed record SaveWidgetRequest(string Title, string Explanation, string Prompt, string Sql, string Template);
public sealed record WidgetDto(int Id, string Title, string Explanation, string Prompt, DateTime UpdatedAt);
public sealed record RenderResponse(string? Html, string? Error);
public sealed record BuiltinWidgetDto(string Key, string Title, string Explanation);

/// <summary>
/// /api/ai/widgets: the browser runs the Gemini loop (like the assistant) and calls these to try SQL and templates,
/// save widgets and render them. Not part of the core REST contract, so excluded from the OpenAPI document.
/// Every widget belongs to one user; other users get 404.
/// </summary>
public static class WidgetEndpoints
{
    public static void Map(IEndpointRouteBuilder app)
    {
        var api = app.MapGroup("/api/ai").RequirePermission(Permissions.SeriesRead).ExcludeFromDescription();

        api.MapGet("/widgets/schema", Schema);
        api.MapPost("/widgets/try", Try);
        api.MapGet("/widgets", List);
        api.MapPost("/widgets", Create);
        api.MapPut("/widgets/{id:int}", Update);
        api.MapDelete("/widgets/{id:int}", Delete);
        api.MapGet("/widgets/{id:int}/render", Render);
        api.MapGet("/widgets/builtin", () => BuiltinWidgets.All.Select(w => new BuiltinWidgetDto(w.Key, w.Title, w.Explanation)));
        api.MapGet("/widgets/builtin/{key}/render", RenderBuiltin);
        api.MapGet("/dashboard/layout", GetLayout);
        api.MapPut("/dashboard/layout", PutLayout);
    }

    private static int UserId(ClaimsPrincipal user) => user.GetUserId() ?? throw new UnauthorizedAccessException();
    private static string UserName(ClaimsPrincipal user) => user.FindFirstValue(ClaimTypes.Name) ?? "";

    /// <summary>The <c>widgets</c> views as text for Gemini: description, then column names and SQL types.</summary>
    private static async Task<IResult> Schema(AiDbContext db, CancellationToken ct)
    {
        var columns = await db.Database
            .SqlQueryRaw<SchemaColumn>(
                "SELECT TABLE_NAME AS [Table], COLUMN_NAME AS [Column], DATA_TYPE AS [Type], ORDINAL_POSITION AS [Position] " +
                "FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = 'widgets'")
            .ToListAsync(ct);

        var text = new StringBuilder();
        foreach (var view in columns.GroupBy(c => c.Table).OrderBy(g => g.Key == "ActiveSeries" ? 0 : g.Key == "SeriesSteps" ? 1 : 2).ThenBy(g => g.Key))
        {
            text.Append("### widgets.").AppendLine(view.Key);
            if (WidgetViews.Descriptions.TryGetValue(view.Key, out var description)) text.AppendLine(description);
            text.AppendLine(string.Join(", ", view.OrderBy(c => c.Position).Select(c => $"{c.Column} {c.Type}")));
            text.AppendLine();
        }
        return Results.Ok(new { schema = text.ToString() });
    }

    private sealed record SchemaColumn(string Table, string Column, string Type, int Position);

    /// <summary>
    /// The builder's one tool call: runs the SQL once and renders the template with its rows and with none. Returns
    /// the columns and sample rows even when only the template fails, so Gemini can fix it without another query.
    /// </summary>
    private static async Task<TryWidgetResponse> Try(TryWidgetRequest req, ClaimsPrincipal user, WidgetQueryRunner runner, CancellationToken ct)
    {
        WidgetQueryResult result;
        try
        {
            result = await runner.RunAsync(req.Sql, UserId(user), ct);
        }
        catch (WidgetQueryException ex)
        {
            return new TryWidgetResponse(false, ex.Message, [], 0, [], false, null);
        }

        var sample = result.Rows.Take(5).ToList();
        try
        {
            var html = WidgetRenderer.Render(req.Template, result, runner.Today, UserName(user));
            try
            {
                WidgetRenderer.Render(req.Template, new WidgetQueryResult(result.Columns, [], false), runner.Today, UserName(user));
            }
            catch (WidgetTemplateException ex)
            {
                return new TryWidgetResponse(false, EmptyStateError + ex.Message, result.Columns, result.Rows.Count, sample, result.Truncated, null);
            }
            return new TryWidgetResponse(true, null, result.Columns, result.Rows.Count, sample, result.Truncated, html);
        }
        catch (WidgetTemplateException ex)
        {
            return new TryWidgetResponse(false, ex.Message, result.Columns, result.Rows.Count, sample, result.Truncated, null);
        }
    }

    private const string EmptyStateError = "Šablona padá, když dotaz nevrátí žádné řádky (row_count = 0): ";

    private static async Task<(string? Html, string? Error, int RowCount)> TryRender(
        string sql, string template, ClaimsPrincipal user, WidgetQueryRunner runner, bool checkEmpty, CancellationToken ct)
    {
        try
        {
            var result = await runner.RunAsync(sql, UserId(user), ct);
            var html = WidgetRenderer.Render(template, result, runner.Today, UserName(user));
            if (checkEmpty)
            {
                try
                {
                    WidgetRenderer.Render(template, new WidgetQueryResult(result.Columns, [], false), runner.Today, UserName(user));
                }
                catch (WidgetTemplateException ex)
                {
                    return (null, EmptyStateError + ex.Message, result.Rows.Count);
                }
            }
            return (html, null, result.Rows.Count);
        }
        catch (Exception ex) when (ex is WidgetQueryException or WidgetTemplateException)
        {
            return (null, ex.Message, 0);
        }
    }

    private static async Task<List<WidgetDto>> List(ClaimsPrincipal user, AiDbContext db, CancellationToken ct)
    {
        var me = UserId(user);
        return await db.Widgets.AsNoTracking().Where(w => w.OwnerUserId == me).OrderBy(w => w.Id)
            .Select(w => new WidgetDto(w.Id, w.Title, w.Explanation, w.Prompt, w.UpdatedAt))
            .ToListAsync(ct);
    }

    private static async Task<IResult> Create(SaveWidgetRequest req, ClaimsPrincipal user, AiDbContext db, WidgetQueryRunner runner, CancellationToken ct)
    {
        if (await Validate(req, user, runner, ct) is { } problem) return problem;
        var now = DateTime.UtcNow;
        var widget = new Widget { OwnerUserId = UserId(user), CreatedAt = now };
        Apply(widget, req, now);
        db.Widgets.Add(widget);
        await db.SaveChangesAsync(ct);
        return Results.Created($"/api/ai/widgets/{widget.Id}", ToDto(widget));
    }

    private static async Task<IResult> Update(int id, SaveWidgetRequest req, ClaimsPrincipal user, AiDbContext db, WidgetQueryRunner runner, CancellationToken ct)
    {
        var me = UserId(user);
        var widget = await db.Widgets.FirstOrDefaultAsync(w => w.Id == id && w.OwnerUserId == me, ct);
        if (widget is null) return Results.NotFound();
        if (await Validate(req, user, runner, ct) is { } problem) return problem;
        Apply(widget, req, DateTime.UtcNow);
        await db.SaveChangesAsync(ct);
        return Results.Ok(ToDto(widget));
    }

    private static async Task<IResult> Delete(int id, ClaimsPrincipal user, AiDbContext db, CancellationToken ct)
    {
        var me = UserId(user);
        var deleted = await db.Widgets.Where(w => w.Id == id && w.OwnerUserId == me).ExecuteDeleteAsync(ct);
        return deleted == 0 ? Results.NotFound() : Results.NoContent();
    }

    private static async Task<IResult> Render(int id, ClaimsPrincipal user, AiDbContext db, WidgetQueryRunner runner, CancellationToken ct)
    {
        var me = UserId(user);
        var widget = await db.Widgets.AsNoTracking().FirstOrDefaultAsync(w => w.Id == id && w.OwnerUserId == me, ct);
        if (widget is null) return Results.NotFound();
        var (html, error, _) = await TryRender(widget.Sql, widget.Template, user, runner, checkEmpty: false, ct);
        return Results.Ok(new RenderResponse(html, error));
    }

    private static async Task<IResult> RenderBuiltin(string key, ClaimsPrincipal user, WidgetQueryRunner runner, CancellationToken ct)
    {
        if (BuiltinWidgets.Find(key) is not { } widget) return Results.NotFound();
        var (html, error, _) = await TryRender(widget.Sql, widget.Template, user, runner, checkEmpty: false, ct);
        return Results.Ok(new RenderResponse(html, error));
    }

    private static async Task<IResult> GetLayout(ClaimsPrincipal user, AiDbContext db, CancellationToken ct)
    {
        var me = UserId(user);
        var layout = await db.DashboardLayouts.AsNoTracking().FirstOrDefaultAsync(l => l.UserId == me, ct);
        return layout is null ? Results.Ok(new { layout = (object?)null }) : Results.Text($"{{\"layout\":{layout.LayoutJson}}}", "application/json");
    }

    private static async Task<IResult> PutLayout(JsonElement body, ClaimsPrincipal user, AiDbContext db, CancellationToken ct)
    {
        if (body.ValueKind != JsonValueKind.Object || !body.TryGetProperty("layout", out var layout) || layout.ValueKind != JsonValueKind.Object)
            return Results.Problem("Očekávám { layout: { … } }.", statusCode: 400);
        var json = layout.GetRawText();
        if (json.Length > 100_000) return Results.Problem("Rozložení je příliš velké.", statusCode: 400);

        var me = UserId(user);
        var row = await db.DashboardLayouts.FirstOrDefaultAsync(l => l.UserId == me, ct);
        if (row is null) db.DashboardLayouts.Add(row = new DashboardLayout { UserId = me });
        row.LayoutJson = json;
        row.UpdatedAt = DateTime.UtcNow;
        await db.SaveChangesAsync(ct);
        return Results.NoContent();
    }

    private static async Task<IResult?> Validate(SaveWidgetRequest req, ClaimsPrincipal user, WidgetQueryRunner runner, CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(req.Title)) return Results.Problem("Widget nemá název.", statusCode: 400);
        var (_, error, _) = await TryRender(req.Sql, req.Template, user, runner, checkEmpty: true, ct);
        return error is null ? null : Results.Problem(error, statusCode: 400);
    }

    private static void Apply(Widget w, SaveWidgetRequest req, DateTime now)
    {
        w.Title = Trim(req.Title, 200);
        w.Explanation = Trim(req.Explanation ?? "", 1000);
        w.Prompt = Trim(req.Prompt ?? "", 4000);
        w.Sql = req.Sql;
        w.Template = req.Template;
        w.UpdatedAt = now;
    }

    private static string Trim(string s, int max) => s.Length <= max ? s.Trim() : s[..max].Trim();

    private static WidgetDto ToDto(Widget w) => new(w.Id, w.Title, w.Explanation, w.Prompt, w.UpdatedAt);
}
