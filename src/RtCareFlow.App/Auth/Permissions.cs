using RtCareFlow.App.Domain;

namespace RtCareFlow.App.Auth;

/// <summary>
/// The fixed permission list (contract: docs/CONTRACTS.md § Permissions). Endpoints check these, never role names.
/// Adding a permission = add a constant + an entry in <see cref="All"/>.
/// </summary>
public static class Permissions
{
    public const string SeriesRead = "series.read";
    public const string SeriesEdit = "series.edit";
    public const string SeriesAssign = "series.assign";
    public const string StepComplete = "step.complete";
    public const string StepOverride = "step.override";
    public const string ArchiveManage = "archive.manage";
    public const string SeriesDelete = "series.delete";
    public const string IntakeRead = "intake.read";
    public const string IntakeConfirm = "intake.confirm";
    public const string DashboardRead = "dashboard.read";
    public const string UsersManage = "users.manage";
    public const string RolesManage = "roles.manage";
    public const string DataIssuesManage = "dataissues.manage";
    public const string OutboxRead = "outbox.read";
    public const string OutboxManage = "outbox.manage";
    public const string JobsRun = "jobs.run";
    public const string LookupsManage = "lookups.manage";

    public record PermissionInfo(string Code, string Group, string DisplayName);

    /// <summary>Every permission with its Czech UI label.</summary>
    public static readonly IReadOnlyList<PermissionInfo> All =
    [
        new(SeriesRead, "Série", "Zobrazit pacienty a série"),
        new(SeriesEdit, "Série", "Zakládat a upravovat pacienty, série a kurzy"),
        new(SeriesAssign, "Série", "Přiřazovat pracovníky ke krokům"),
        new(StepComplete, "Série", "Dokončovat a vracet kroky své role"),
        new(StepOverride, "Série", "Dokončovat a vracet kroky jakékoli role"),
        new(ArchiveManage, "Série", "Archivovat série"),
        new(SeriesDelete, "Série", "Mazat a obnovovat série a pacienty"),
        new(IntakeRead, "Import", "Zobrazit import z CT"),
        new(IntakeConfirm, "Import", "Potvrzovat a zamítat import"),
        new(DashboardRead, "Provoz", "Zobrazit provoz LU1–LU5"),
        new(UsersManage, "Správa", "Spravovat uživatele"),
        new(RolesManage, "Správa", "Spravovat role a oprávnění"),
        new(DataIssuesManage, "Správa", "Spravovat datové chyby a migraci"),
        new(OutboxRead, "Správa", "Zobrazit odchozí zprávy (ARIA, e-mail)"),
        new(OutboxManage, "Správa", "Znovu odeslat odchozí zprávy"),
        new(JobsRun, "Správa", "Ručně spouštět úlohy"),
        new(LookupsManage, "Správa", "Spravovat číselníky (lokality, techniky, přístroje)"),
    ];

    public record SeedRole(string Name, string DisplayName, string[] Permissions);

    /// <summary>The three seed roles.</summary>
    public static readonly IReadOnlyList<SeedRole> SeedRoles =
    [
        new(RoleCodes.Physician, "Lékař",
            [SeriesRead, SeriesEdit, SeriesAssign, StepComplete, IntakeRead, DashboardRead]),
        new(RoleCodes.MedicalPhysicist, "Radiologický fyzik",
            [SeriesRead, SeriesEdit, SeriesAssign, StepComplete, ArchiveManage, IntakeRead, IntakeConfirm, DashboardRead, OutboxRead]),
        new(RoleCodes.Admin, "Administrátor", All.Select(p => p.Code).ToArray()),
    ];
}
