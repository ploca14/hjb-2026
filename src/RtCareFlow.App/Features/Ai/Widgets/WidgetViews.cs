namespace RtCareFlow.App.Features.Ai.Widgets;

/// <summary>
/// The read-only <c>widgets</c> schema Gemini writes SQL against. Views, not the raw tables, so the obvious query gives
/// the number the app shows: deleted series are gone, "late" and "current step" follow the core rules
/// (SeriesQueries), and Czech names sit next to the stored English enum values. "Today" and "me" come from
/// SESSION_CONTEXT, set by <see cref="WidgetQueryRunner"/> before every query.
/// Re-created on every start (CREATE OR ALTER), so editing a view here only needs a restart.
/// </summary>
public static class WidgetViews
{
    private const string Today = "CAST(SESSION_CONTEXT(N'Today') AS date)";
    private const string Me = "CAST(SESSION_CONTEXT(N'UserId') AS int)";

    public static readonly string[] Statements =
    [
        "IF SCHEMA_ID(N'widgets') IS NULL EXEC(N'CREATE SCHEMA widgets AUTHORIZATION dbo');",

        $"""
        CREATE OR ALTER VIEW widgets.SeriesSteps AS
        SELECT st.Id AS StepStateId,
               st.SeriesId,
               CONCAT('C', s.Number) AS SeriesCode,
               st.CourseId,
               CASE WHEN c.Id IS NULL THEN NULL ELSE CONCAT('C', s.Number, '.', c.Number) END AS CourseCode,
               s.PatientId,
               p.LastName + N' ' + p.FirstName AS PatientName,
               p.BirthNumber,
               st.Step,
               d.DisplayName AS StepDisplayName,
               d.[Order] AS StepOrder,
               d.ResponsibleRole,
               st.Status,
               CASE st.Status WHEN 'Pending' THEN N'Čeká' WHEN 'Open' THEN N'Otevřený'
                              WHEN 'Done' THEN N'Hotovo' WHEN 'NotApplicable' THEN N'Nerelevantní' END AS StatusDisplayName,
               st.DueDate,
               st.AssigneeUserId,
               NULLIF(LTRIM(CONCAT(u.LastName, N' ', u.FirstName)), N'') AS AssigneeName,
               CAST(st.CompletedAt AS date) AS CompletedDate,
               st.CompletedByUserId,
               CAST(CASE WHEN st.Status = 'Open' AND st.DueDate < {Today} THEN 1 ELSE 0 END AS bit) AS IsLate,
               CASE WHEN st.Status = 'Open' AND st.DueDate < {Today} THEN DATEDIFF(day, st.DueDate, {Today}) END AS DaysLate,
               CAST(CASE WHEN st.AssigneeUserId = {Me} THEN 1 ELSE 0 END AS bit) AS IsAssignedToMe,
               s.IsArchived
        FROM dbo.WorkflowStepStates st
        JOIN dbo.Series s ON s.Id = st.SeriesId AND s.IsDeleted = 0
        JOIN dbo.Patients p ON p.Id = s.PatientId
        JOIN dbo.WorkflowStepDefinitions d ON d.Step = st.Step
        LEFT JOIN dbo.Courses c ON c.Id = st.CourseId
        LEFT JOIN dbo.Users u ON u.Id = st.AssigneeUserId;
        """,

        $"""
        CREATE OR ALTER VIEW widgets.ActiveSeries AS
        SELECT s.Id AS SeriesId,
               CONCAT('C', s.Number) AS SeriesCode,
               s.PatientId,
               p.LastName + N' ' + p.FirstName AS PatientName,
               p.BirthNumber,
               s.CtSimulationDate,
               s.ContouringDate,
               s.RecordAndVerifyDate,
               s.StartDate,
               DATEDIFF(day, {Today}, s.StartDate) AS DaysToStart,
               s.IsArchived,
               s.Note,
               (SELECT COUNT(*) FROM dbo.Courses c WHERE c.SeriesId = s.Id) AS CourseCount,
               cur.Step AS CurrentStep,
               cur.DisplayName AS CurrentStepDisplayName,
               cur.ResponsibleRole AS CurrentStepResponsibleRole,
               cur.DueDate AS CurrentStepDueDate,
               cur.AssigneeUserId AS CurrentAssigneeUserId,
               cur.AssigneeName AS CurrentAssigneeName,
               CAST(CASE WHEN cur.AssigneeUserId = {Me} THEN 1 ELSE 0 END AS bit) AS IsCurrentStepMine,
               CAST(CASE WHEN EXISTS (SELECT 1 FROM dbo.WorkflowStepStates x
                                      WHERE x.SeriesId = s.Id AND x.Status = 'Open' AND x.DueDate < {Today})
                         THEN 1 ELSE 0 END AS bit) AS HasOverdueStep,
               CAST(CASE WHEN s.ContouringDate < {Today}
                          AND EXISTS (SELECT 1 FROM dbo.WorkflowStepStates x
                                      WHERE x.SeriesId = s.Id AND x.CourseId IS NULL AND x.Step = 'Contouring' AND x.Status <> 'Done')
                         THEN 1 ELSE 0 END AS bit) AS ContouringOverdue
        FROM dbo.Series s
        JOIN dbo.Patients p ON p.Id = s.PatientId
        OUTER APPLY (
            SELECT TOP 1 st.Step, d.DisplayName, d.ResponsibleRole, st.DueDate, st.AssigneeUserId,
                   NULLIF(LTRIM(CONCAT(u.LastName, N' ', u.FirstName)), N'') AS AssigneeName
            FROM dbo.WorkflowStepStates st
            JOIN dbo.WorkflowStepDefinitions d ON d.Step = st.Step
            LEFT JOIN dbo.Users u ON u.Id = st.AssigneeUserId
            WHERE st.SeriesId = s.Id AND st.Status = 'Open'
            ORDER BY d.[Order], CASE WHEN st.AssigneeUserId IS NULL THEN 1 ELSE 0 END, st.Id
        ) cur
        WHERE s.IsDeleted = 0;
        """,

        """
        CREATE OR ALTER VIEW widgets.Courses AS
        SELECT c.Id AS CourseId,
               c.SeriesId,
               CONCAT('C', s.Number, '.', c.Number) AS CourseCode,
               s.PatientId,
               p.LastName + N' ' + p.FirstName AS PatientName,
               c.SiteId, si.Name AS SiteName,
               c.TechniqueId, t.Name AS TechniqueName,
               c.MachineId, m.Name AS MachineName,
               c.IsPlanned, c.IsVerified, c.IsActive,
               s.IsArchived
        FROM dbo.Courses c
        JOIN dbo.Series s ON s.Id = c.SeriesId AND s.IsDeleted = 0
        JOIN dbo.Patients p ON p.Id = s.PatientId
        LEFT JOIN dbo.Sites si ON si.Id = c.SiteId
        LEFT JOIN dbo.Techniques t ON t.Id = c.TechniqueId
        LEFT JOIN dbo.Machines m ON m.Id = c.MachineId;
        """,

        $"""
        CREATE OR ALTER VIEW widgets.Staff AS
        SELECT u.Id AS UserId,
               LTRIM(CONCAT(u.LastName, N' ', u.FirstName)) AS Name,
               r.Name AS RoleCode,
               r.DisplayName AS RoleDisplayName,
               u.IsActive,
               CAST(CASE WHEN u.Id = {Me} THEN 1 ELSE 0 END AS bit) AS IsMe
        FROM dbo.Users u
        JOIN dbo.Roles r ON r.Id = u.RoleId;
        """,

        "CREATE OR ALTER VIEW widgets.Machines AS SELECT Id AS MachineId, Name, IsActive FROM dbo.Machines;",
        "CREATE OR ALTER VIEW widgets.Sites AS SELECT Id AS SiteId, Name, IsActive FROM dbo.Sites;",
        "CREATE OR ALTER VIEW widgets.Techniques AS SELECT Id AS TechniqueId, Name, PlanningDays, RequiresVerification, IsActive FROM dbo.Techniques;",

        "IF USER_ID(N'widget_reader') IS NULL CREATE USER widget_reader WITHOUT LOGIN;",
        "GRANT SELECT ON SCHEMA::widgets TO widget_reader;",
    ];

    /// <summary>What Gemini reads about each view (row unit, keys, meaning of values), next to the generated columns.</summary>
    public static readonly IReadOnlyDictionary<string, string> Descriptions = new Dictionary<string, string>
    {
        ["ActiveSeries"] =
            "1 řádek = 1 ozařovací série (nesmazaná). Klíč SeriesId. Pacient může mít víc sérií. " +
            "Aktivní série = IsArchived = 0 (tak to počítá celá aplikace). CurrentStep = aktuální krok série " +
            "(nejnižší otevřený krok). HasOverdueStep = série má aspoň jeden otevřený krok po termínu. " +
            "ContouringOverdue = konturace není hotová a ContouringDate < dnes. DaysToStart = dny do zahájení (záporné = už začala).",
        ["SeriesSteps"] =
            "1 řádek = 1 krok workflow jedné série (krok Verification je po kurzech, takže série může mít víc řádků " +
            "Verification). Klíč StepStateId. Pro počty sérií použij COUNT(DISTINCT SeriesId). " +
            "Step (anglický kód): CtSimulation, DataDownload, Contouring, Planning, Verification, RecordAndVerify, Start. " +
            "Status: Pending (čeká, ještě nedostupný), Open (aktuální), Done, NotApplicable. " +
            "IsLate = Status = 'Open' a DueDate < dnes. ResponsibleRole: MedicalPhysicist nebo Physician (CtSimulation: system).",
        ["Courses"] =
            "1 řádek = 1 kurz (část série na jednom přístroji). Klíč CourseId. Série může mít 0 až N kurzů; " +
            "spojení se sériemi přes SeriesId násobí řádky, proto pro počty sérií použij COUNT(DISTINCT SeriesId).",
        ["Staff"] =
            "1 řádek = 1 uživatel (lékař, fyzik, admin). RoleCode: Physician (lékař), MedicalPhysicist (radiologický fyzik), Admin. " +
            "IsMe = přihlášený uživatel.",
        ["Machines"] = "1 řádek = 1 ozařovač (LU1–LU5).",
        ["Sites"] = "1 řádek = 1 lokalita ozařování (diagnóza/oblast).",
        ["Techniques"] = "1 řádek = 1 technika ozařování. PlanningDays = pracovní dny na plánování.",
    };
}
