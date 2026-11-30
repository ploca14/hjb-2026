using System.Net;
using System.Net.Http.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using RtCareFlow.App.Auth;
using RtCareFlow.App.Events;
using RtCareFlow.App.Features.Patients;
using RtCareFlow.App.Features.SeriesFeature;

namespace RtCareFlow.Tests;

[Collection("api")]
public class ApiAuthTests(ApiFactory app)
{
    [Fact]
    public async Task Login_returns_me_with_permissions_and_bad_password_is_401()
    {
        var client = app.CreateClient();
        var me = await ApiFactory.Read<MeDto>(await client.PostAsJsonAsync("/api/auth/login", new LoginRequest("fyzik", ApiFactory.Password)));
        Assert.Equal("MedicalPhysicist", me.RoleName);
        Assert.Contains(Permissions.ArchiveManage, me.Permissions);
        Assert.DoesNotContain(Permissions.UsersManage, me.Permissions);
        Assert.Equal(app.Services.GetRequiredService<RtCareFlow.App.Domain.IAppClock>().Today, me.Today);

        var bad = await app.CreateClient().PostAsJsonAsync("/api/auth/login", new LoginRequest("fyzik", "wrong"));
        Assert.Equal(HttpStatusCode.Unauthorized, bad.StatusCode);
    }

    [Fact]
    public async Task Me_requires_login_and_logout_clears_cookie()
    {
        Assert.Equal(HttpStatusCode.Unauthorized, (await app.CreateClient().GetAsync("/api/auth/me")).StatusCode);
        var client = await app.LoginAsync("lekar");
        Assert.Equal("Physician", (await ApiFactory.Read<MeDto>(await client.GetAsync("/api/auth/me"))).RoleName);
        Assert.Equal(HttpStatusCode.NoContent, (await client.PostAsync("/api/auth/logout", null)).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await client.GetAsync("/api/auth/me")).StatusCode);
    }

    [Fact]
    public async Task Preferences_are_saved_and_validated()
    {
        var client = await app.NoPermissionClientAsync(); // only needs a login
        Assert.Equal(HttpStatusCode.NoContent, (await client.PutAsJsonAsync("/api/auth/me/preferences", new UpdatePreferencesRequest("kanban"))).StatusCode);
        Assert.Equal("kanban", (await ApiFactory.Read<MeDto>(await client.GetAsync("/api/auth/me"))).PreferredView);
        Assert.Equal(HttpStatusCode.BadRequest, (await client.PutAsJsonAsync("/api/auth/me/preferences", new UpdatePreferencesRequest("matrix"))).StatusCode);
    }

    [Fact]
    public async Task Users_endpoints_need_users_manage()
    {
        var fyzik = await app.LoginAsync("fyzik");
        Assert.Equal(HttpStatusCode.Forbidden, (await fyzik.GetAsync("/api/users")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await fyzik.PostAsJsonAsync("/api/users", new CreateUserRequest("A", "B", 1, null, null, null, null))).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await fyzik.PutAsJsonAsync($"/api/users/{app.Ids.Fyzik}", new UpdateUserRequest("A", "B", 1, null, null, true, null))).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await app.CreateClient().GetAsync("/api/users")).StatusCode);
    }

    [Fact]
    public async Task Admin_creates_and_updates_users_with_events()
    {
        var admin = await app.LoginAsync("admin");
        var roles = await ApiFactory.Read<List<RoleDto>>(await admin.GetAsync("/api/roles"));
        var physicianRole = roles.Single(r => r.Name == "Physician").Id;
        var physicistRole = roles.Single(r => r.Name == "MedicalPhysicist").Id;

        var userName = "novy" + Guid.NewGuid().ToString("N")[..6];
        var created = await ApiFactory.Read<UserDto>(await admin.PostAsJsonAsync("/api/users",
            new CreateUserRequest("Jan", "Novák", physicianRole, userName, ApiFactory.StrongPassword, "jan@example.test", "DR123")), HttpStatusCode.Created);
        Assert.True(created.CanLogin);
        Assert.Equal("Novák Jan", created.DisplayName);
        await app.LoginAsync(userName, ApiFactory.StrongPassword);

        var dup = await admin.PostAsJsonAsync("/api/users", new CreateUserRequest("X", "Y", physicianRole, userName, ApiFactory.StrongPassword, null, null));
        Assert.Equal(HttpStatusCode.Conflict, dup.StatusCode);

        var noLogin = await ApiFactory.Read<UserDto>(await admin.PostAsJsonAsync("/api/users",
            new CreateUserRequest("Karel", "Bez Loginu", physicistRole, null, null, null, null)), HttpStatusCode.Created);
        Assert.False(noLogin.CanLogin);

        var updated = await ApiFactory.Read<UserDto>(await admin.PutAsJsonAsync($"/api/users/{created.Id}",
            new UpdateUserRequest("Jan", "Novák", physicistRole, null, "DR124", false, null)));
        Assert.Equal("MedicalPhysicist", updated.RoleName);
        Assert.False(updated.IsActive);
        var inactiveLogin = await app.CreateClient().PostAsJsonAsync("/api/auth/login", new LoginRequest(userName, ApiFactory.StrongPassword));
        Assert.Equal(HttpStatusCode.Unauthorized, inactiveLogin.StatusCode);

        var users = await ApiFactory.Read<List<UserDto>>(await admin.GetAsync("/api/users"));
        Assert.Contains(users, u => u.Id == noLogin.Id);

        var events = await app.EventsAsync(q => q.Where(e => e.EntityType == "User" && e.EntityId == created.Id));
        Assert.Equal([EventTypes.UserCreated, EventTypes.UserUpdated], events.Select(e => e.Type));
        Assert.DoesNotContain(ApiFactory.StrongPassword, string.Join("", events.Select(e => e.Payload)));
        Assert.All(events, e => Assert.Equal("Admin Demo", e.Actor));
    }

    [Fact]
    public async Task Roles_endpoints_need_roles_manage()
    {
        var lekar = await app.LoginAsync("lekar");
        Assert.Equal(HttpStatusCode.Forbidden, (await lekar.GetAsync("/api/roles")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await lekar.GetAsync("/api/permissions")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await lekar.PostAsJsonAsync("/api/roles", new SaveRoleRequest("X", "X", null, []))).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await lekar.PutAsJsonAsync("/api/roles/1", new SaveRoleRequest("X", "X", null, []))).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await lekar.DeleteAsync($"/api/roles/{app.Ids.NoPermRole}")).StatusCode);
    }

    [Fact]
    public async Task Unused_custom_role_is_deleted_with_its_permissions_and_an_event()
    {
        var admin = await app.LoginAsync("admin");
        var code = "Temp" + Letters(6);
        var role = await ApiFactory.Read<RoleDto>(await admin.PostAsJsonAsync("/api/roles",
            new SaveRoleRequest(code, "Dočasná", "Na smazání", [Permissions.SeriesRead, Permissions.SeriesEdit])), HttpStatusCode.Created);
        Assert.Equal(0, role.UserCount);

        var res = await admin.DeleteAsync($"/api/roles/{role.Id}");
        Assert.Equal(HttpStatusCode.NoContent, res.StatusCode);

        var roles = await ApiFactory.Read<List<RoleDto>>(await admin.GetAsync("/api/roles"));
        Assert.DoesNotContain(roles, r => r.Id == role.Id);
        Assert.Equal(0, await app.DbAsync(db => db.RolePermissions.CountAsync(p => p.RoleId == role.Id)));
        Assert.Equal(HttpStatusCode.NotFound, (await admin.DeleteAsync($"/api/roles/{role.Id}")).StatusCode);

        var events = await app.EventsAsync(q => q.Where(e => e.EntityType == "Role" && e.EntityId == role.Id));
        Assert.Equal([EventTypes.RoleCreated, EventTypes.RoleDeleted], events.Select(e => e.Type));
        Assert.Contains(code, events[1].Payload);
        Assert.Contains("Dočasná", events[1].Payload);
        Assert.Contains(Permissions.SeriesEdit, events[1].Payload);
        Assert.Equal(app.Ids.Admin, events[1].UserId);
    }

    [Fact]
    public async Task System_role_cannot_be_deleted()
    {
        var admin = await app.LoginAsync("admin");
        var roles = await ApiFactory.Read<List<RoleDto>>(await admin.GetAsync("/api/roles"));
        foreach (var system in roles.Where(r => r.IsSystem))
        {
            var res = await admin.DeleteAsync($"/api/roles/{system.Id}");
            Assert.Equal(HttpStatusCode.Conflict, res.StatusCode);
            var body = await res.Content.ReadAsStringAsync();
            Assert.Contains("SystemRole", body);
            Assert.Contains("Systémovou roli nelze smazat.", body);
        }
        Assert.Equal(roles.Count(r => r.IsSystem),
            (await ApiFactory.Read<List<RoleDto>>(await admin.GetAsync("/api/roles"))).Count(r => r.IsSystem));
    }

    [Fact]
    public async Task Role_with_users_cannot_be_deleted_even_when_they_are_inactive()
    {
        var admin = await app.LoginAsync("admin");
        var role = await ApiFactory.Read<RoleDto>(await admin.PostAsJsonAsync("/api/roles",
            new SaveRoleRequest("Busy" + Letters(6), "Obsazená", null, [])), HttpStatusCode.Created);
        var users = new List<UserDto>();
        for (var i = 0; i < 3; i++)
            users.Add(await ApiFactory.Read<UserDto>(await admin.PostAsJsonAsync("/api/users",
                new CreateUserRequest("Test", $"Uživatel{i}", role.Id, null, null, null, null)), HttpStatusCode.Created));

        var res = await admin.DeleteAsync($"/api/roles/{role.Id}");
        Assert.Equal(HttpStatusCode.Conflict, res.StatusCode);
        var body = await res.Content.ReadAsStringAsync();
        Assert.Contains("RoleInUse", body);
        Assert.Contains("Roli má přiřazené 3 uživatele. Nejdřív je přesuňte do jiné role.", body);

        // deactivated users still hold the role
        foreach (var u in users)
            await ApiFactory.Read<UserDto>(await admin.PutAsJsonAsync($"/api/users/{u.Id}",
                new UpdateUserRequest(u.FirstName, u.LastName, role.Id, null, null, false, null)));
        Assert.Equal(HttpStatusCode.Conflict, (await admin.DeleteAsync($"/api/roles/{role.Id}")).StatusCode);

        // moved to another role → deletable
        foreach (var u in users)
            await ApiFactory.Read<UserDto>(await admin.PutAsJsonAsync($"/api/users/{u.Id}",
                new UpdateUserRequest(u.FirstName, u.LastName, app.Ids.NoPermRole, null, null, false, null)));
        Assert.Equal(HttpStatusCode.NoContent, (await admin.DeleteAsync($"/api/roles/{role.Id}")).StatusCode);
        var events = await app.EventsAsync(q => q.Where(e => e.EntityType == "Role" && e.EntityId == role.Id && e.Type == EventTypes.RoleDeleted));
        Assert.Single(events);
    }

    [Fact]
    public async Task Deleting_an_unknown_role_is_404()
    {
        var admin = await app.LoginAsync("admin");
        var res = await admin.DeleteAsync("/api/roles/999999");
        Assert.Equal(HttpStatusCode.NotFound, res.StatusCode);
        Assert.Contains("Role neexistuje.", await res.Content.ReadAsStringAsync());
    }

    [Fact]
    public async Task Role_permission_change_applies_without_relogin()
    {
        var admin = await app.LoginAsync("admin");
        var perms = await ApiFactory.Read<List<PermissionDto>>(await admin.GetAsync("/api/permissions"));
        Assert.Equal(Permissions.All.Count, perms.Count);

        var code = "Viewer" + Letters(6);
        var role = await ApiFactory.Read<RoleDto>(await admin.PostAsJsonAsync("/api/roles",
            new SaveRoleRequest(code, "Jen čtení", null, [Permissions.SeriesRead])), HttpStatusCode.Created);
        Assert.Equal(HttpStatusCode.Conflict, (await admin.PostAsJsonAsync("/api/roles", new SaveRoleRequest(code, "Dup", null, []))).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await admin.PostAsJsonAsync("/api/roles", new SaveRoleRequest(code + "x", "Bad", null, ["nope.read"]))).StatusCode);

        var userName = "view" + Guid.NewGuid().ToString("N")[..6];
        await ApiFactory.Read<UserDto>(await admin.PostAsJsonAsync("/api/users",
            new CreateUserRequest("Věra", "Čtenářová", role.Id, userName, ApiFactory.StrongPassword, null, null)), HttpStatusCode.Created);
        await app.ClearMustChangePasswordAsync(userName);
        var viewer = await app.LoginAsync(userName, ApiFactory.StrongPassword);
        Assert.Equal(HttpStatusCode.OK, (await viewer.GetAsync("/api/series")).StatusCode);
        var newPatient = new CreatePatientRequest(ApiFactory.NewBirthNumber(), "Role", "Test");
        Assert.Equal(HttpStatusCode.Forbidden, (await viewer.PostAsJsonAsync("/api/patients", newPatient)).StatusCode);

        var updated = await ApiFactory.Read<RoleDto>(await admin.PutAsJsonAsync($"/api/roles/{role.Id}",
            new SaveRoleRequest(code, "Čtení a úpravy", null, [Permissions.SeriesRead, Permissions.SeriesEdit])));
        Assert.Equal(1, updated.UserCount);
        Assert.Equal(HttpStatusCode.Created, (await viewer.PostAsJsonAsync("/api/patients", newPatient)).StatusCode);

        var events = await app.EventsAsync(q => q.Where(e => e.EntityType == "Role" && e.EntityId == role.Id));
        Assert.Equal([EventTypes.RoleCreated, EventTypes.RoleUpdated], events.Select(e => e.Type));
        Assert.Contains("series.edit", events[1].Payload);

        var system = (await ApiFactory.Read<List<RoleDto>>(await admin.GetAsync("/api/roles"))).Single(r => r.Name == "Physician");
        var rename = await admin.PutAsJsonAsync($"/api/roles/{system.Id}", new SaveRoleRequest("Doctor", system.DisplayName, null, system.Permissions));
        Assert.Equal(HttpStatusCode.Conflict, rename.StatusCode);
    }

    [Theory]
    [InlineData("Nurse")]
    [InlineData("senior-physicist")]
    [InlineData("A-b-C")]
    public async Task Role_code_with_letters_and_hyphens_is_accepted(string prefix)
    {
        var admin = await app.LoginAsync("admin");
        var code = prefix + "-" + Letters(6);
        var role = await ApiFactory.Read<RoleDto>(await admin.PostAsJsonAsync("/api/roles",
            new SaveRoleRequest(code, "Platný kód", null, [Permissions.SeriesRead])), HttpStatusCode.Created);
        Assert.Equal(code, role.Name); // case is kept as typed
    }

    [Theory]
    [InlineData("nurse1")]
    [InlineData("nurse_two")]
    [InlineData("-nurse")]
    [InlineData("nurse-")]
    [InlineData("nurse--two")]
    [InlineData("sestra-vedoucí")]
    [InlineData("two words")]
    public async Task Role_code_with_other_characters_is_400_on_create_and_update(string code)
    {
        var admin = await app.LoginAsync("admin");
        var create = await admin.PostAsJsonAsync("/api/roles", new SaveRoleRequest(code, "Neplatný kód", null, []));
        Assert.Equal(HttpStatusCode.BadRequest, create.StatusCode);
        Assert.Contains("InvalidRoleCode", await create.Content.ReadAsStringAsync());

        var valid = "Valid" + Letters(6);
        var role = await ApiFactory.Read<RoleDto>(await admin.PostAsJsonAsync("/api/roles",
            new SaveRoleRequest(valid, "Platný kód", null, [])), HttpStatusCode.Created);
        var update = await admin.PutAsJsonAsync($"/api/roles/{role.Id}", new SaveRoleRequest(code, "Platný kód", null, []));
        Assert.Equal(HttpStatusCode.BadRequest, update.StatusCode);
        Assert.Contains("InvalidRoleCode", await update.Content.ReadAsStringAsync());
    }

    [Fact]
    public async Task Role_code_longer_than_50_is_400()
    {
        var admin = await app.LoginAsync("admin");
        var res = await admin.PostAsJsonAsync("/api/roles", new SaveRoleRequest(new string('a', 51), "Dlouhý kód", null, []));
        Assert.Equal(HttpStatusCode.BadRequest, res.StatusCode);
    }

    [Fact]
    public async Task Role_name_code_and_description_are_editable_with_an_event()
    {
        var admin = await app.LoginAsync("admin");
        var role = await ApiFactory.Read<RoleDto>(await admin.PostAsJsonAsync("/api/roles",
            new SaveRoleRequest("Nurse" + Letters(6), "Sestra", null, [Permissions.SeriesRead])), HttpStatusCode.Created);

        var newCode = "head-nurse-" + Letters(6);
        var updated = await ApiFactory.Read<RoleDto>(await admin.PutAsJsonAsync($"/api/roles/{role.Id}",
            new SaveRoleRequest(newCode, "Vrchní sestra", "Vede sestry na oddělení", role.Permissions)));
        Assert.Equal(newCode, updated.Name);
        Assert.Equal("Vrchní sestra", updated.DisplayName);
        Assert.Equal("Vede sestry na oddělení", updated.Description);
        Assert.Equal([Permissions.SeriesRead], updated.Permissions);

        // Uniqueness ignores case.
        var other = await ApiFactory.Read<RoleDto>(await admin.PostAsJsonAsync("/api/roles",
            new SaveRoleRequest("Other" + Letters(6), "Jiná", null, [])), HttpStatusCode.Created);
        var clash = await admin.PutAsJsonAsync($"/api/roles/{other.Id}", new SaveRoleRequest(newCode.ToUpperInvariant(), "Jiná", null, []));
        Assert.Equal(HttpStatusCode.Conflict, clash.StatusCode);

        var events = await app.EventsAsync(q => q.Where(e => e.EntityType == "Role" && e.EntityId == role.Id));
        Assert.Equal([EventTypes.RoleCreated, EventTypes.RoleUpdated], events.Select(e => e.Type));
        Assert.Contains(newCode, events[1].Payload);
        Assert.Contains("Vrchní sestra", events[1].Payload);
    }

    [Fact]
    public async Task System_role_keeps_its_code_but_name_and_description_change()
    {
        var admin = await app.LoginAsync("admin");
        var system = (await ApiFactory.Read<List<RoleDto>>(await admin.GetAsync("/api/roles"))).Single(r => r.Name == "MedicalPhysicist");
        var updated = await ApiFactory.Read<RoleDto>(await admin.PutAsJsonAsync($"/api/roles/{system.Id}",
            new SaveRoleRequest(system.Name, system.DisplayName, "Radiologičtí fyzici oddělení", system.Permissions)));
        Assert.Equal("Radiologičtí fyzici oddělení", updated.Description);
        Assert.Equal("MedicalPhysicist", updated.Name);
        var restore = await admin.PutAsJsonAsync($"/api/roles/{system.Id}", new SaveRoleRequest(system.Name, system.DisplayName, system.Description, system.Permissions));
        Assert.Equal(HttpStatusCode.OK, restore.StatusCode);

        var rename = await admin.PutAsJsonAsync($"/api/roles/{system.Id}", new SaveRoleRequest("medical-physicist", system.DisplayName, null, system.Permissions));
        Assert.Equal(HttpStatusCode.Conflict, rename.StatusCode);
    }

    /// <summary>Random lowercase letters, for unique role codes that pass the letters-and-hyphens rule.</summary>
    internal static string Letters(int n) =>
        new(Enumerable.Range(0, n).Select(_ => (char)('a' + Random.Shared.Next(26))).ToArray());

    [Fact]
    public async Task Actor_name_on_events_is_the_display_name()
    {
        var fyzik = await app.LoginAsync("fyzik");
        var s = await app.CreateSeriesAsync(fyzik, withCourse: false);
        var events = await app.EventsAsync(q => q.Where(e => e.SeriesId == s.Id));
        Assert.All(events, e => Assert.Equal("Fyzik Demo", e.Actor));
        Assert.All(events, e => Assert.Equal(app.Ids.Fyzik, e.UserId));
        _ = await ApiFactory.Read<SeriesDetailDto>(await fyzik.GetAsync($"/api/series/{s.Id}"));
    }
}
