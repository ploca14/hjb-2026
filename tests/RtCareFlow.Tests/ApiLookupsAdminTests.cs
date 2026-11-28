using System.Net;
using System.Net.Http.Json;
using RtCareFlow.App.Auth;
using RtCareFlow.App.Dashboard;
using RtCareFlow.App.Events;
using RtCareFlow.App.Features.Lookups;
using RtCareFlow.App.Features.SeriesFeature;

namespace RtCareFlow.Tests;

/// <summary>Správa → Číselníky: /api/admin/sites|techniques|machines (lookups.manage).</summary>
[Collection("api")]
public class ApiLookupsAdminTests(ApiFactory app)
{
    private static string Unique(string prefix) => prefix + " " + ApiAuthTests.Letters(6);

    [Fact]
    public async Task Lookup_admin_endpoints_need_lookups_manage()
    {
        var fyzik = await app.LoginAsync("fyzik");
        var item = new SaveLookupItemRequest("X", null, null);
        var technique = new SaveTechniqueRequest("X", null, null, 3, false);
        foreach (var kind in new[] { "sites", "machines", "techniques" })
        {
            Assert.Equal(HttpStatusCode.Forbidden, (await fyzik.GetAsync($"/api/admin/{kind}")).StatusCode);
            object body = kind == "techniques" ? technique : item;
            Assert.Equal(HttpStatusCode.Forbidden, (await fyzik.PostAsJsonAsync($"/api/admin/{kind}", body)).StatusCode);
            Assert.Equal(HttpStatusCode.Forbidden, (await fyzik.PutAsJsonAsync($"/api/admin/{kind}/1", body)).StatusCode);
            Assert.Equal(HttpStatusCode.Unauthorized, (await app.CreateClient().GetAsync($"/api/admin/{kind}")).StatusCode);
        }

        var noPerm = await app.NoPermissionClientAsync();
        Assert.Equal(HttpStatusCode.Forbidden, (await noPerm.GetAsync("/api/admin/machines")).StatusCode);
    }

    [Fact]
    public async Task Admin_has_lookups_manage()
    {
        var admin = await app.LoginAsync("admin");
        var me = await ApiFactory.Read<RtCareFlow.App.Auth.MeDto>(await admin.GetAsync("/api/auth/me"));
        Assert.Contains(Permissions.LookupsManage, me.Permissions);
    }

    [Fact]
    public async Task The_lu_dashboard_names_a_machine_by_its_aria_id()
    {
        var admin = await app.LoginAsync("admin");
        var name = Unique("Ozařovna");
        var created = await ApiFactory.Read<LookupAdminItemDto>(await admin.PostAsJsonAsync("/api/admin/machines",
            new SaveLookupItemRequest(name, "TrueBeam", "TrueBeam_LU5")), HttpStatusCode.Created);
        try
        {
            // PatientActivity.csv (the pack) has MachineId TrueBeam_LU5 rows on 10. 11. 2026.
            var dto = await ApiFactory.Read<MachineDashboardDto>(await admin.GetAsync("/api/dashboard/machines?date=2026-11-10"));
            Assert.Contains(name, dto.Machines);
            Assert.DoesNotContain("LU5", dto.Machines); // the seeded "LU5" has no ARIA id, so it is not a column
            Assert.Contains("LU1", dto.Machines);       // no machine has TrueBeam_LU1 → the suffix rule
            Assert.True(dto.Cells.Single(c => c.Machine == name && c.Day == new DateOnly(2026, 11, 10)).TreatedPatients > 0);
        }
        finally
        {
            await admin.PutAsJsonAsync($"/api/admin/machines/{created.Id}", new SaveLookupItemRequest(name, "TrueBeam", null, IsActive: false));
        }
    }

    [Fact]
    public async Task Admin_adds_edits_and_deactivates_a_machine_with_events()
    {
        var admin = await app.LoginAsync("admin");
        var name = Unique("LU");
        var created = await ApiFactory.Read<LookupAdminItemDto>(await admin.PostAsJsonAsync("/api/admin/machines",
            new SaveLookupItemRequest($"  {name} ", "TrueBeam", " TrueBeam_X ")), HttpStatusCode.Created);
        Assert.Equal(name, created.Name);
        Assert.Equal("TrueBeam_X", created.ExternalId);
        Assert.True(created.IsActive);
        Assert.Equal(0, created.CourseCount);

        // A second active machine with the same name is refused; an inactive one is allowed.
        Assert.Equal(HttpStatusCode.Conflict, (await admin.PostAsJsonAsync("/api/admin/machines", new SaveLookupItemRequest(name, null, null))).StatusCode);
        await ApiFactory.Read<LookupAdminItemDto>(await admin.PostAsJsonAsync("/api/admin/machines",
            new SaveLookupItemRequest(name, "vyřazený", null, IsActive: false)), HttpStatusCode.Created);

        var updated = await ApiFactory.Read<LookupAdminItemDto>(await admin.PutAsJsonAsync($"/api/admin/machines/{created.Id}",
            new SaveLookupItemRequest(name, "TrueBeam 2", "TB2", IsActive: false)));
        Assert.Equal("TB2", updated.ExternalId);
        Assert.False(updated.IsActive);

        var list = await ApiFactory.Read<List<LookupAdminItemDto>>(await admin.GetAsync("/api/admin/machines"));
        Assert.Contains(list, m => m.Id == created.Id && !m.IsActive);

        // Forms read GET /api/lookups and offer only the active rows.
        var lookups = await ApiFactory.Read<LookupsDto>(await admin.GetAsync("/api/lookups"));
        Assert.DoesNotContain(lookups.Machines, m => m.Id == created.Id && m.IsActive);

        var events = await app.EventsAsync(q => q.Where(e => e.EntityType == "Machine" && e.EntityId == created.Id));
        Assert.Equal([EventTypes.LookupCreated, EventTypes.LookupUpdated], events.Select(e => e.Type));
        Assert.Contains("TB2", events[1].Payload);
        Assert.Contains("isActive", events[1].Payload);
        Assert.All(events, e => Assert.Equal("Admin Demo", e.Actor));
    }

    [Fact]
    public async Task Site_update_without_changes_writes_no_event()
    {
        var admin = await app.LoginAsync("admin");
        var name = Unique("lokalita");
        var site = await ApiFactory.Read<LookupAdminItemDto>(await admin.PostAsJsonAsync("/api/admin/sites",
            new SaveLookupItemRequest(name, null, "S1")), HttpStatusCode.Created);
        await ApiFactory.Read<LookupAdminItemDto>(await admin.PutAsJsonAsync($"/api/admin/sites/{site.Id}", new SaveLookupItemRequest(name, null, "S1")));
        var events = await app.EventsAsync(q => q.Where(e => e.EntityType == "Site" && e.EntityId == site.Id));
        Assert.Equal([EventTypes.LookupCreated], events.Select(e => e.Type));

        Assert.Equal(HttpStatusCode.NotFound, (await admin.PutAsJsonAsync("/api/admin/sites/999999", new SaveLookupItemRequest("x", null, null))).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await admin.PostAsJsonAsync("/api/admin/sites", new SaveLookupItemRequest("  ", null, null))).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await admin.PostAsJsonAsync("/api/admin/sites", new SaveLookupItemRequest("x", null, new string('9', 51)))).StatusCode);
    }

    [Fact]
    public async Task Technique_keeps_planning_days_and_verification_and_counts_courses()
    {
        var admin = await app.LoginAsync("admin");
        var list = await ApiFactory.Read<List<TechniqueAdminDto>>(await admin.GetAsync("/api/admin/techniques"));
        var imrt = list.Single(t => t.Id == app.Ids.TechImrt);
        Assert.Equal(3, imrt.PlanningDays);
        Assert.True(imrt.RequiresVerification);

        var fyzik = await app.LoginAsync("fyzik");
        await app.CreateSeriesAsync(fyzik, techniqueId: app.Ids.TechImrt);
        var after = (await ApiFactory.Read<List<TechniqueAdminDto>>(await admin.GetAsync("/api/admin/techniques"))).Single(t => t.Id == app.Ids.TechImrt);
        Assert.True(after.CourseCount > imrt.CourseCount);

        var name = Unique("VMAT");
        var created = await ApiFactory.Read<TechniqueAdminDto>(await admin.PostAsJsonAsync("/api/admin/techniques",
            new SaveTechniqueRequest(name, "Volumetric arc", "VMAT-1", 5, true)), HttpStatusCode.Created);
        Assert.Equal(5, created.PlanningDays);
        Assert.True(created.RequiresVerification);

        var updated = await ApiFactory.Read<TechniqueAdminDto>(await admin.PutAsJsonAsync($"/api/admin/techniques/{created.Id}",
            new SaveTechniqueRequest(name, "Volumetric arc", "VMAT-1", 4, false)));
        Assert.Equal(4, updated.PlanningDays);
        Assert.False(updated.RequiresVerification);

        Assert.Equal(HttpStatusCode.BadRequest, (await admin.PutAsJsonAsync($"/api/admin/techniques/{created.Id}",
            new SaveTechniqueRequest(name, null, null, 31, false))).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await admin.PutAsJsonAsync($"/api/admin/techniques/{created.Id}",
            new SaveTechniqueRequest(name, null, null, -1, false))).StatusCode);

        var lookups = await ApiFactory.Read<LookupsDto>(await admin.GetAsync("/api/lookups"));
        Assert.Contains(lookups.Techniques, t => t.Id == created.Id && t.PlanningDays == 4 && t.IsActive);

        var events = await app.EventsAsync(q => q.Where(e => e.EntityType == "Technique" && e.EntityId == created.Id));
        Assert.Equal([EventTypes.LookupCreated, EventTypes.LookupUpdated], events.Select(e => e.Type));
        Assert.Contains("planningDays", events[1].Payload);
    }

    [Fact]
    public async Task Deactivated_site_stays_on_existing_courses()
    {
        var admin = await app.LoginAsync("admin");
        var fyzik = await app.LoginAsync("fyzik");
        var name = Unique("lokalita");
        var site = await ApiFactory.Read<LookupAdminItemDto>(await admin.PostAsJsonAsync("/api/admin/sites",
            new SaveLookupItemRequest(name, null, null)), HttpStatusCode.Created);
        var series = await app.CreateSeriesAsync(fyzik, withCourse: false);
        await ApiFactory.Read<SeriesDetailDto>(await fyzik.PostAsJsonAsync($"/api/series/{series.Id}/courses",
            new CreateCourseRequest(null, site.Id, app.Ids.TechImrt, app.Ids.Machines[0], null)), HttpStatusCode.Created);

        var off = await ApiFactory.Read<LookupAdminItemDto>(await admin.PutAsJsonAsync($"/api/admin/sites/{site.Id}",
            new SaveLookupItemRequest(name, null, null, IsActive: false)));
        Assert.False(off.IsActive);
        Assert.Equal(1, off.CourseCount);

        var detail = await ApiFactory.Read<SeriesDetailDto>(await fyzik.GetAsync($"/api/series/{series.Id}"));
        Assert.Contains(detail.Courses, c => c.SiteName == name);
    }
}
