using Microsoft.SqlServer.TransactSql.ScriptDom;

namespace RtCareFlow.App.Features.Ai.Widgets;

/// <summary>
/// Lets through exactly one read-only SELECT over the <c>widgets</c> views. Fail-closed: anything it does not
/// recognise as allowed is refused. The DB user <c>widget_reader</c> is the second line of defence.
/// </summary>
public static class WidgetSqlGuard
{
    private static readonly HashSet<string> ForbiddenFunctions = new(StringComparer.OrdinalIgnoreCase)
    {
        "GETDATE", "GETUTCDATE", "SYSDATETIME", "SYSUTCDATETIME", "SYSDATETIMEOFFSET",
        "OPENROWSET", "OPENQUERY", "OPENDATASOURCE", "OPENXML",
    };

    /// <summary>Null when the SQL is allowed, otherwise a Czech message for Gemini / the user.</summary>
    public static string? Validate(string sql)
    {
        if (string.IsNullOrWhiteSpace(sql)) return "SQL je prázdné.";

        var fragment = new TSql170Parser(initialQuotedIdentifiers: true).Parse(new StringReader(sql), out var errors);
        if (errors.Count > 0)
            return "SQL nejde přečíst: " + string.Join("; ", errors.Take(3).Select(e => $"řádek {e.Line}: {e.Message}"));

        if (fragment is not TSqlScript { Batches.Count: 1 } script || script.Batches[0].Statements.Count != 1)
            return "Povolený je právě jeden příkaz SELECT.";
        if (script.Batches[0].Statements[0] is not SelectStatement select)
            return "Povolený je jen příkaz SELECT.";
        if (select.Into is not null)
            return "SELECT … INTO není povolený.";

        // CTE names first: the visitor may reach a reference to a CTE before its definition.
        var ctes = (select.WithCtesAndXmlNamespaces?.CommonTableExpressions ?? [])
            .Select(c => c.ExpressionName.Value)
            .ToHashSet(StringComparer.OrdinalIgnoreCase);
        var visitor = new Visitor(ctes);
        select.Accept(visitor);
        return visitor.Error;
    }

    private sealed class Visitor(HashSet<string> ctes) : TSqlFragmentVisitor
    {
        private readonly HashSet<string> _ctes = ctes;
        public string? Error { get; private set; }

        private void Fail(string message) => Error ??= message;

        public override void Visit(NamedTableReference node)
        {
            var name = node.SchemaObject;
            if (name.ServerIdentifier is not null || name.DatabaseIdentifier is not null)
                Fail("Odkaz na jinou databázi nebo server není povolený.");
            else if (name.SchemaIdentifier is null && _ctes.Contains(name.BaseIdentifier.Value))
                return;
            else if (!string.Equals(name.SchemaIdentifier?.Value, "widgets", StringComparison.OrdinalIgnoreCase))
                Fail($"Tabulka {string.Join('.', name.Identifiers.Select(i => i.Value))} není dostupná. Používej jen pohledy widgets.*.");
        }

        public override void Visit(FunctionCall node)
        {
            if (node.CallTarget is not null)
                Fail($"Volání funkce {node.FunctionName.Value} přes schéma není povolené.");
            else if (ForbiddenFunctions.Contains(node.FunctionName.Value))
                Fail($"Funkce {node.FunctionName.Value} není povolená. Dnešní datum ber ze sloupců pohledů (DaysToStart, IsLate) nebo z CAST(SESSION_CONTEXT(N'Today') AS date).");
        }

        public override void Visit(ParameterlessCall node) =>
            Fail("CURRENT_TIMESTAMP, CURRENT_USER a podobné nejsou povolené. Dnešní datum je CAST(SESSION_CONTEXT(N'Today') AS date).");

        public override void Visit(SchemaObjectFunctionTableReference node) => Fail("Tabulkové funkce nejsou povolené.");
        public override void Visit(OpenRowsetTableReference node) => Fail("OPENROWSET není povolený.");
        public override void Visit(OpenQueryTableReference node) => Fail("OPENQUERY není povolený.");
        public override void Visit(AdHocTableReference node) => Fail("OPENDATASOURCE není povolený.");
        public override void Visit(BulkOpenRowset node) => Fail("OPENROWSET není povolený.");
        public override void Visit(OpenXmlTableReference node) => Fail("OPENXML není povolený.");
    }
}
