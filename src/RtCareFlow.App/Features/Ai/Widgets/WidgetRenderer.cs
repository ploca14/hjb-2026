using System.Globalization;
using System.Net;
using Ganss.Xss;
using Scriban;
using Scriban.Runtime;

namespace RtCareFlow.App.Features.Ai.Widgets;

/// <summary>Thrown when a template does not parse or fails while rendering; the message is safe to show to Gemini.</summary>
public sealed class WidgetTemplateException(string message) : Exception(message);

/// <summary>
/// Renders a widget's Scriban template (native syntax) with the query rows and sanitizes the HTML. String values are
/// HTML-encoded before the template sees them, so data can never become markup. UI SDK web components (<c>ui-*</c>),
/// inline SVG, <c>class</c> and <c>style</c> survive, and links to a series detail (<c>/series/{id}</c>); scripts, event
/// attributes, other links, images and forms do not.
/// </summary>
public static partial class WidgetRenderer
{
    [System.Text.RegularExpressions.GeneratedRegex(@"^/series/\d+$")]
    private static partial System.Text.RegularExpressions.Regex SeriesLink();

    private static readonly CultureInfo Cs = CultureInfo.GetCultureInfo("cs-CZ");

    public static string Render(string templateText, WidgetQueryResult result, DateOnly today, string userName)
    {
        var template = Template.Parse(templateText);
        if (template.HasErrors)
            throw new WidgetTemplateException("Šablona nejde přečíst: " + string.Join("; ", template.Messages.Take(3)));

        var globals = new ScriptObject
        {
            ["rows"] = ToScript(result.Rows),
            ["row_count"] = result.Rows.Count,
            ["truncated"] = result.Truncated,
            ["today"] = today.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
            ["user_name"] = WebUtility.HtmlEncode(userName),
        };
        globals.Import("format_date", new Func<object?, string>(FormatDate));
        globals.Import("format_day", new Func<object?, string>(FormatDay));
        globals.Import("format_number", new Func<object?, int, string>(FormatNumber));

        // Strict: a misspelt variable or column (r.Pocet vs r.pocet) is an error Gemini can fix, not an empty cell.
        var context = new TemplateContext
        {
            StrictVariables = true, EnableRelaxedMemberAccess = false, LoopLimit = 5000, RecursiveLimit = 50,
        };
        context.PushGlobal(globals);

        string html;
        try
        {
            html = template.Render(context);
        }
        catch (Exception ex) when (ex is Scriban.Syntax.ScriptRuntimeException or InvalidOperationException or ArgumentException)
        {
            throw new WidgetTemplateException("Chyba při vykreslení šablony: " + ex.Message);
        }

        return Sanitizer.Sanitize(html);
    }

    private static ScriptArray ToScript(IReadOnlyList<Dictionary<string, object?>> rows)
    {
        var array = new ScriptArray(rows.Count);
        foreach (var row in rows)
        {
            var item = new ScriptObject();
            foreach (var (key, value) in row)
                item[key] = value is string s ? WebUtility.HtmlEncode(s) : value;
            array.Add(item);
        }
        return array;
    }

    private static string FormatDate(object? value) =>
        value is string s && DateOnly.TryParse(s.AsSpan(0, Math.Min(10, s.Length)), CultureInfo.InvariantCulture, out var d)
            ? d.ToString("d. M. yyyy", Cs)
            : "";

    private static string FormatDay(object? value) =>
        value is string s && DateOnly.TryParse(s.AsSpan(0, Math.Min(10, s.Length)), CultureInfo.InvariantCulture, out var d)
            ? d.ToString("ddd d. M.", Cs)
            : "";

    private static string FormatNumber(object? value, int decimals) => value switch
    {
        null => "",
        IConvertible c => Convert.ToDouble(c, CultureInfo.InvariantCulture).ToString("N" + Math.Clamp(decimals, 0, 4), Cs),
        _ => value.ToString() ?? "",
    };

    // ---------- sanitizer ----------

    private static readonly string[] SvgTags =
        ["svg", "g", "rect", "line", "polyline", "polygon", "path", "circle", "ellipse", "text", "tspan", "title", "defs", "lineargradient", "stop"];

    private static readonly string[] SvgAttributes =
    [
        "viewbox", "preserveaspectratio", "x", "y", "x1", "y1", "x2", "y2", "cx", "cy", "r", "rx", "ry", "d", "points",
        "fill", "fill-opacity", "stroke", "stroke-width", "stroke-dasharray", "stroke-linecap", "stroke-linejoin", "opacity",
        "text-anchor", "dominant-baseline", "font-size", "font-weight", "transform", "offset", "stop-color", "xmlns",
    ];

    private static readonly HtmlSanitizer Sanitizer = CreateSanitizer();

    private static HtmlSanitizer CreateSanitizer()
    {
        var s = new HtmlSanitizer { AllowDataAttributes = true };
        // <button> stays: UI SDK tabs, tooltips and accordions put a native button inside their trigger parts.
        // Without a form it can only toggle those components.
        foreach (var tag in new[] { "form", "input", "select", "textarea", "option", "img" })
            s.AllowedTags.Remove(tag);
        foreach (var tag in SvgTags) s.AllowedTags.Add(tag);
        s.AllowedTags.Add("time");
        foreach (var attr in SvgAttributes) s.AllowedAttributes.Add(attr);
        foreach (var attr in new[] { "class", "style", "role", "title", "id", "hidden", "datetime", "type" }) s.AllowedAttributes.Add(attr);
        s.AllowedSchemes.Clear();
        s.AllowedAttributes.Remove("target");
        // The only URL a widget may hold: a series detail inside the app (the dashboard opens it in the router).
        s.FilterUrl += (_, e) =>
        {
            if (!SeriesLink().IsMatch(e.OriginalUrl)) e.SanitizedUrl = null;
        };

        // UI SDK web components and their attributes (value, max, orientation, default-value, …), and aria-*.
        s.RemovingTag += (_, e) =>
        {
            if (e.Tag.TagName.StartsWith("UI-", StringComparison.OrdinalIgnoreCase)) e.Cancel = true;
        };
        s.RemovingAttribute += (_, e) =>
        {
            var name = e.Attribute.Name;
            if (name.StartsWith("on", StringComparison.OrdinalIgnoreCase) || e.Attribute.Value.Contains("javascript:", StringComparison.OrdinalIgnoreCase))
                return;
            if (name.StartsWith("aria-", StringComparison.OrdinalIgnoreCase)
                || e.Tag.TagName.StartsWith("UI-", StringComparison.OrdinalIgnoreCase))
                e.Cancel = true;
        };
        return s;
    }
}
