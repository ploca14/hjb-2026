using Microsoft.AspNetCore.Mvc;
using RtCareFlow.App.Auth;
using RtCareFlow.App.Domain;
using RtCareFlow.App.Features.History;
using RtCareFlow.App.Features.Lookups;
using RtCareFlow.App.Features.Patients;
using RtCareFlow.App.Features.SeriesFeature;
using RtCareFlow.App.Features.Shared;
using RtCareFlow.App.Features.Statistics;
using RtCareFlow.App.Features.Steps;

namespace RtCareFlow.App.Features;

/// <summary>Lane B: the REST API for patients, series, courses, steps, lookups, statistics.</summary>
public static class FeaturesModule
{
    public static IServiceCollection AddFeatures(this IServiceCollection services)
    {
        services.AddProblemDetails();
        services.AddExceptionHandler<DomainExceptionHandler>();
        services.AddExceptionHandler<DuplicateKeyExceptionHandler>();
        services.AddExceptionHandler<ConcurrencyExceptionHandler>();
        services.AddScoped<SeriesQueries>();
        services.AddScoped<SeriesService>();
        services.AddScoped<PatientService>();
        services.AddScoped<StepService>();
        services.AddScoped<HistoryService>();
        services.AddScoped<LookupService>();
        services.AddScoped<LookupAdminService>();
        services.AddScoped<StatisticsService>();
        return services;
    }

    public static IEndpointRouteBuilder MapFeatureEndpoints(this IEndpointRouteBuilder app)
    {
        var api = app.MapGroup("/api");

        api.MapGet("/lookups", (LookupService svc, CancellationToken ct) => svc.GetAsync(ct))
            .WithTags("Lookups").RequirePermission(Permissions.SeriesRead)
            .WithSummary("Sites, techniques, machines, assignable people and step definitions")
            .Produces<LookupsDto>().WithStandardErrors();

        MapLookupAdmin(api.MapGroup("/admin").WithTags("Lookups admin").RequirePermission(Permissions.LookupsManage));
        MapPatients(api.MapGroup("/patients").WithTags("Patients"));
        MapSeries(api.MapGroup("/series").WithTags("Series"));

        api.MapPut("/courses/{id:int}", async (int id, UpdateCourseRequest req, SeriesService svc, SeriesQueries q, CancellationToken ct) =>
                await q.GetDetailAsync(await svc.UpdateCourseAsync(id, req, ct), ct))
            .WithTags("Series").RequirePermission(Permissions.SeriesEdit)
            .WithSummary("Update a course (site, technique, machine, flags); returns the series detail")
            .WithDescription("Writes CourseUpdated. A changed machineId (moved, set or cleared) also notifies the series' planning " +
                             "physicist (MachineChanged: bell and/or e-mail) in the same transaction; nothing is sent to ARIA.")
            .Produces<SeriesDetailDto>().WithStandardErrors();

        var steps = api.MapGroup("/steps").WithTags("Steps");
        steps.MapPost("/{id:int}/assign", async (int id, AssignStepRequest req, StepService svc, SeriesQueries q, CancellationToken ct) =>
                await q.GetDetailAsync(await svc.AssignAsync(id, req, ct), ct))
            .RequirePermission(Permissions.SeriesAssign)
            .WithSummary("Assign (or unassign) a person to a step")
            .WithDescription("The assignee's role must equal the step's responsibleRole (else 409 RoleMismatch). Writes StepAssigned and " +
                             "notifies ARIA/e-mail for DataDownload, Contouring and Planning. Done/NotApplicable steps → 409.")
            .WithRequestExample(new { assigneeUserId = 2, reason = (string?)null })
            .Produces<SeriesDetailDto>().ProducesProblem(409).WithStandardErrors();
        steps.MapPost("/{id:int}/complete", async (int id, CompleteStepRequest req, StepService svc, SeriesQueries q, CancellationToken ct) =>
                await q.GetDetailAsync(await svc.CompleteAsync(id, req, ct), ct))
            .RequirePermission(Permissions.StepComplete)
            .WithSummary("Complete the current (Open) step; optionally hand the next step over")
            .WithDescription("Only an Open step (else 409 StepNotOpen). The caller's role must equal responsibleRole unless they hold " +
                             "step.override (else 403). Verification → course isVerified; Planning → isPlanned on active courses. " +
                             "nextAssigneeUserId assigns the step that opens next (second StepAssigned event).")
            .WithRequestExample(new { nextAssigneeUserId = 3, reason = (string?)null })
            .Produces<SeriesDetailDto>().ProducesProblem(409).WithStandardErrors();

        steps.MapPost("/{id:int}/reopen", async (int id, ReopenStepRequest req, StepService svc, SeriesQueries q, CancellationToken ct) =>
                await q.GetDetailAsync(await svc.ReopenAsync(id, req, ct), ct))
            .RequirePermission(Permissions.StepComplete)
            .WithSummary("Return the last done step to Open (undo a mistaken completion); a reason is required")
            .WithDescription("Only the last done step of the series (highest order; any done Verification course of that level), else 409 " +
                             "StepNotLastDone. Not Done → 409 StepNotDone; the system step CtSimulation → 409 StepNotReopenable; no reason → 400. " +
                             "Same role rule as complete (403 unless the caller's role is responsibleRole or they hold step.override). " +
                             "Steps opened after it go back to Pending and keep their assignees; completedAt/completedBy are cleared " +
                             "(kept in the StepReopened event); Verification clears the course's isVerified, Planning clears isPlanned. " +
                             "Nothing is sent to ARIA (assignments don't change).")
            .WithRequestExample(new { reason = "Hotovo kliknuto omylem" })
            .Produces<SeriesDetailDto>().ProducesProblem(409).WithStandardErrors();

        api.MapGet("/statistics", (StatisticsGroupBy groupBy, StatisticsService svc, CancellationToken ct) => svc.GetAsync(groupBy, ct))
            .WithTags("Statistics").RequirePermission(Permissions.SeriesRead)
            .WithSummary("Series and course counts grouped by machine, site, technique, physician or physicist")
            .Produces<List<StatisticsRowDto>>().WithStandardErrors();

        return app;
    }

    /// <summary>Správa → Číselníky. No delete: deactivate instead (isActive = false), because courses reference the rows.</summary>
    private static void MapLookupAdmin(RouteGroupBuilder admin)
    {
        const string nameRule = "Two active rows of one kind may not share a name (409 LookupNameTaken); inactive duplicates are fine. " +
                                "isActive = false hides the row from GET /api/lookups forms but keeps it on existing courses.";

        admin.MapGet("/sites", (LookupAdminService svc, CancellationToken ct) => svc.ListSitesAsync(ct))
            .WithSummary("All sites (lokality), inactive included, with the number of courses using each")
            .Produces<List<LookupAdminItemDto>>().WithStandardErrors();
        admin.MapPost("/sites", async (SaveLookupItemRequest req, LookupAdminService svc, CancellationToken ct) =>
            {
                var site = await svc.CreateSiteAsync(req, ct);
                return Results.Created($"/api/admin/sites/{site.Id}", site);
            })
            .WithSummary("Add a site").WithDescription(nameRule)
            .WithRequestExample(new { name = "prsa", note = (string?)null, externalId = "BREAST", isActive = true })
            .Produces<LookupAdminItemDto>(201).ProducesProblem(409).WithStandardErrors();
        admin.MapPut("/sites/{id:int}", (int id, SaveLookupItemRequest req, LookupAdminService svc, CancellationToken ct) => svc.UpdateSiteAsync(id, req, ct))
            .WithSummary("Update or deactivate a site").WithDescription(nameRule)
            .Produces<LookupAdminItemDto>().ProducesProblem(409).WithStandardErrors();

        admin.MapGet("/techniques", (LookupAdminService svc, CancellationToken ct) => svc.ListTechniquesAsync(ct))
            .WithSummary("All techniques, inactive included, with the number of courses using each")
            .Produces<List<TechniqueAdminDto>>().WithStandardErrors();
        admin.MapPost("/techniques", async (SaveTechniqueRequest req, LookupAdminService svc, CancellationToken ct) =>
            {
                var technique = await svc.CreateTechniqueAsync(req, ct);
                return Results.Created($"/api/admin/techniques/{technique.Id}", technique);
            })
            .WithSummary("Add a technique (planningDays 0–30 or null)").WithDescription(nameRule)
            .WithRequestExample(new { name = "VMAT", note = "Volumetric modulated arc therapy", externalId = (string?)null, planningDays = 5, requiresVerification = true, isActive = true })
            .Produces<TechniqueAdminDto>(201).ProducesProblem(409).WithStandardErrors();
        admin.MapPut("/techniques/{id:int}", (int id, SaveTechniqueRequest req, LookupAdminService svc, CancellationToken ct) => svc.UpdateTechniqueAsync(id, req, ct))
            .WithSummary("Update or deactivate a technique")
            .WithDescription(nameRule + " planningDays and requiresVerification apply when a series' due dates are next recalculated.")
            .Produces<TechniqueAdminDto>().ProducesProblem(409).WithStandardErrors();

        admin.MapGet("/machines", (LookupAdminService svc, CancellationToken ct) => svc.ListMachinesAsync(ct))
            .WithSummary("All machines (přístroje), inactive included, with the number of courses using each")
            .Produces<List<LookupAdminItemDto>>().WithStandardErrors();
        admin.MapPost("/machines", async (SaveLookupItemRequest req, LookupAdminService svc, CancellationToken ct) =>
            {
                var machine = await svc.CreateMachineAsync(req, ct);
                return Results.Created($"/api/admin/machines/{machine.Id}", machine);
            })
            .WithSummary("Add a machine").WithDescription(nameRule)
            .WithRequestExample(new { name = "LU8", note = "TrueBeam", externalId = "TrueBeam_LU8", isActive = true })
            .Produces<LookupAdminItemDto>(201).ProducesProblem(409).WithStandardErrors();
        admin.MapPut("/machines/{id:int}", (int id, SaveLookupItemRequest req, LookupAdminService svc, CancellationToken ct) => svc.UpdateMachineAsync(id, req, ct))
            .WithSummary("Update or deactivate a machine").WithDescription(nameRule)
            .Produces<LookupAdminItemDto>().ProducesProblem(409).WithStandardErrors();
    }

    private static void MapPatients(RouteGroupBuilder patients)
    {
        patients.MapGet("/", (string? search, PatientService svc, CancellationToken ct) => svc.SearchAsync(search, ct))
            .RequirePermission(Permissions.SeriesRead)
            .WithSummary("Search patients by birth number, last or first name (max 200)")
            .Produces<List<PatientDto>>().WithStandardErrors();
        patients.MapGet("/{id:int}", (int id, PatientService svc, CancellationToken ct) => svc.GetAsync(id, ct))
            .RequirePermission(Permissions.SeriesRead).Produces<PatientDetailDto>().WithStandardErrors();
        patients.MapPost("/", async (CreatePatientRequest req, PatientService svc, CancellationToken ct) =>
            {
                var patient = await svc.CreateAsync(req, ct);
                return Results.Created($"/api/patients/{patient.Id}", patient);
            })
            .RequirePermission(Permissions.SeriesEdit)
            .WithSummary("Create a patient (409 when the birth number exists)")
            .WithRequestExample(new { birthNumber = "8611156316", lastName = "Bondarenko", firstName = "Jitka" })
            .Produces<PatientDto>(201).ProducesProblem(409).WithStandardErrors();
        patients.MapPut("/{id:int}", (int id, UpdatePatientRequest req, PatientService svc, CancellationToken ct) => svc.UpdateAsync(id, req, ct))
            .RequirePermission(Permissions.SeriesEdit).Produces<PatientDto>().WithStandardErrors();
        patients.MapDelete("/{id:int}", async (int id, [FromBody] DeleteRequest req, PatientService svc, CancellationToken ct) =>
            {
                await svc.DeleteAsync(id, req, ct);
                return Results.NoContent();
            })
            .RequirePermission(Permissions.SeriesDelete)
            .WithSummary("Soft-delete a patient without live series; a reason is required")
            .WithDescription("409 PatientHasSeries while the patient has a non-deleted series. Frees the birth number for a new patient. Writes PatientDeleted.")
            .WithRequestExample(new { reason = "Duplicitní záznam" })
            .Produces(204).ProducesProblem(409).WithStandardErrors();
        patients.MapPost("/{id:int}/series", async (int id, CreateSeriesRequest req, SeriesService svc, SeriesQueries q, CancellationToken ct) =>
            {
                var seriesId = await svc.CreateSeriesAsync(id, req, ct);
                return Results.Created($"/api/series/{seriesId}", await q.GetDetailAsync(seriesId, ct));
            })
            .RequirePermission(Permissions.SeriesEdit)
            .WithSummary("Create a series (number null → next free; a used number → 409 NumberTaken)")
            .WithRequestExample(new { number = (int?)null, ctSimulationDate = "2026-09-10", contouringDate = "2026-09-15", startDate = "2026-09-24", note = (string?)null })
            .Produces<SeriesDetailDto>(201).ProducesProblem(409).WithStandardErrors();
    }

    private static void MapSeries(RouteGroupBuilder series)
    {
        series.MapGet("/", (SeriesFilter? filter, int? machineId, string? search, SeriesSort? sort, int? page, int? pageSize,
                    HttpContext http, SeriesQueries q, CancellationToken ct) =>
                q.ListAsync(Query(filter, machineId, search, sort, http), page, pageSize, ct))
            .RequirePermission(Permissions.SeriesRead)
            .WithSummary("Series list (Přehled sérií / Klasická tabulka / Kanban)")
            .WithDescription("filter: All (default) | Mine | StartingWithin3Days | ReadyForPlanning | IncompleteRecords | ContouringOverdue | Archived. " +
                             "Every filter except Archived hides archived series. machineId = any course on that machine; search = birth number, " +
                             "last or first name. sort default StartDate; page from 1, pageSize default 50 (max 500). kpis ignore the filter.")
            .Produces<SeriesListResponse>().WithStandardErrors();
        series.MapGet("/export.csv", async (SeriesFilter? filter, int? machineId, string? search, SeriesSort? sort,
                    HttpContext http, SeriesQueries q, CancellationToken ct) =>
            {
                var rows = await q.FilteredAsync(Query(filter, machineId, search, sort, http), ct);
                var bytes = SeriesQueries.ToCsv(rows.Select(q.Map));
                return Results.File(bytes, "text/csv; charset=utf-8", $"serie-{DateTime.Now:yyyy-MM-dd}.csv");
            })
            .RequirePermission(Permissions.SeriesRead)
            .WithSummary("Export the filtered list for Excel (UTF-8 BOM, ';', classic table columns, one row per course)")
            .Produces<string>(200, "text/csv").WithStandardErrors();
        series.MapGet("/{id:int}", (int id, SeriesQueries q, CancellationToken ct) => q.GetDetailAsync(id, ct))
            .RequirePermission(Permissions.SeriesRead)
            .WithSummary("Series detail with steps, courses and data issues")
            .Produces<SeriesDetailDto>().WithStandardErrors();
        series.MapPut("/{id:int}", async (int id, UpdateSeriesRequest req, SeriesService svc, SeriesQueries q, CancellationToken ct) =>
            {
                await svc.UpdateSeriesAsync(id, req, ct);
                return await q.GetDetailAsync(id, ct);
            })
            .RequirePermission(Permissions.SeriesEdit)
            .WithSummary("Update dates and note (null clears a field); the R&V date and due dates are recalculated")
            .WithRequestExample(new { ctSimulationDate = "2026-09-10", contouringDate = "2026-09-15", startDate = "2026-09-28", note = "Posunuto zahájení", reason = "Domluveno s pacientem" })
            .Produces<SeriesDetailDto>().WithStandardErrors();
        series.MapPost("/{id:int}/archive", async (int id, ArchiveSeriesRequest req, SeriesService svc, SeriesQueries q, CancellationToken ct) =>
            {
                await svc.ArchiveAsync(id, req, ct);
                return await q.GetDetailAsync(id, ct);
            })
            .RequirePermission(Permissions.ArchiveManage)
            .WithSummary("Archive (isArchived = true) or unarchive a series")
            .Produces<SeriesDetailDto>().WithStandardErrors();
        series.MapGet("/deleted", (SeriesQueries q, CancellationToken ct) => q.ListDeletedAsync(ct))
            .RequirePermission(Permissions.SeriesDelete)
            .WithSummary("Soft-deleted series with who deleted them and why (admin view, for restoring)")
            .Produces<List<DeletedSeriesDto>>().WithStandardErrors();
        series.MapDelete("/{id:int}", async (int id, [FromBody] DeleteRequest req, SeriesService svc, CancellationToken ct) =>
            {
                await svc.DeleteAsync(id, req, ct);
                return Results.NoContent();
            })
            .RequirePermission(Permissions.SeriesDelete)
            .WithSummary("Soft-delete a series; a reason is required (400 without one)")
            .WithDescription("Sets isDeleted (never a physical delete) and writes SeriesDeleted with the reason. The series vanishes from lists, " +
                             "statistics, dashboards and the AI views; FHIR shows it as entered-in-error. Unsent outbox messages wait and go out only if " +
                             "the series is restored; messages already sent stay. The number stays reserved for the default numbering.")
            .WithRequestExample(new { reason = "Založeno omylem" })
            .Produces(204).WithStandardErrors();
        series.MapPost("/{id:int}/restore", async (int id, SeriesService svc, SeriesQueries q, CancellationToken ct) =>
            {
                await svc.RestoreAsync(id, ct);
                return await q.GetDetailAsync(id, ct);
            })
            .RequirePermission(Permissions.SeriesDelete)
            .WithSummary("Restore a deleted series (and its patient, when that was deleted too)")
            .WithDescription("Writes SeriesRestored (and PatientRestored). Not deleted → 409 NotDeleted; the number was taken meanwhile → " +
                             "409 NumberTaken; the patient's birth number was taken by a new patient → 409 BirthNumberExists.")
            .Produces<SeriesDetailDto>().ProducesProblem(409).WithStandardErrors();
        series.MapGet("/{id:int}/history", (int id, HistoryService svc, CancellationToken ct) => svc.ForSeriesAsync(id, ct))
            .RequirePermission(Permissions.SeriesRead)
            .WithSummary("Event log of the series, newest first, with Czech summaries")
            .Produces<List<EventDto>>().WithStandardErrors();
        series.MapPost("/{id:int}/courses", async (int id, CreateCourseRequest req, SeriesService svc, SeriesQueries q, CancellationToken ct) =>
            {
                await svc.AddCourseAsync(id, req, ct);
                return Results.Created($"/api/series/{id}", await q.GetDetailAsync(id, ct));
            })
            .RequirePermission(Permissions.SeriesEdit)
            .WithSummary("Add a course (number null → next free; a used number → 409 NumberTaken)")
            .WithRequestExample(new { number = (int?)null, siteId = 1, techniqueId = 1, machineId = 1, note = (string?)null })
            .Produces<SeriesDetailDto>(201).ProducesProblem(409).WithStandardErrors();
    }

    private static SeriesQuery Query(SeriesFilter? filter, int? machineId, string? search, SeriesSort? sort, HttpContext http) =>
        new(filter ?? SeriesFilter.All, machineId, search, sort ?? SeriesSort.StartDate, http.User.GetUserId());
}
