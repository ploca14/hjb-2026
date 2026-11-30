using System.Net;
using System.Net.Http.Json;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Options;
using RtCareFlow.App.Auth;

namespace RtCareFlow.Tests;

/// <summary>Password policy, forced change, session revocation and the idle timeout (the shared "api" host, Testing env).</summary>
[Collection("api")]
public class AccountsTests(ApiFactory app)
{
    private const string Initial = "Welcome-Initial-1";   // 17 chars: what an admin types for a new person
    private const string Own = "My-own-password-42";

    /// <summary>Creates a login with the Initial password as an admin would; returns the user name.</summary>
    private async Task<(string UserName, UserDto User)> CreateUserAsync(HttpClient admin, bool clearMustChange)
    {
        var userName = "acc" + Guid.NewGuid().ToString("N")[..8];
        var user = await ApiFactory.Read<UserDto>(await admin.PostAsJsonAsync("/api/users",
            new CreateUserRequest("Test", "Účet", app.Ids.NoPermRole, userName, Initial, null, null)), HttpStatusCode.Created);
        if (clearMustChange) await app.ClearMustChangePasswordAsync(userName);
        return (userName, user);
    }

    [Theory]
    [InlineData("kratke-heslo", HttpStatusCode.Created)]   // 12 characters
    [InlineData("kratke-hesl", HttpStatusCode.BadRequest)] // 11
    [InlineData("Demo123!", HttpStatusCode.BadRequest)]
    public async Task Admin_created_users_need_a_password_of_at_least_12_characters(string password, HttpStatusCode expected)
    {
        var admin = await app.LoginAsync("admin");
        var res = await admin.PostAsJsonAsync("/api/users", new CreateUserRequest("Jan", "Heslo", app.Ids.NoPermRole,
            "pol" + Guid.NewGuid().ToString("N")[..8], password, null, null));
        Assert.Equal(expected, res.StatusCode);
        if (expected == HttpStatusCode.BadRequest) Assert.Contains("alespoň 12 znaků", await res.Content.ReadAsStringAsync());
    }

    [Fact]
    public async Task Admin_password_reset_goes_through_the_policy_and_forces_a_change()
    {
        var admin = await app.LoginAsync("admin");
        var (_, user) = await CreateUserAsync(admin, clearMustChange: true);

        var tooShort = await admin.PutAsJsonAsync($"/api/users/{user.Id}", new UpdateUserRequest("Test", "Účet", app.Ids.NoPermRole, null, null, true, "krátké"));
        Assert.Equal(HttpStatusCode.BadRequest, tooShort.StatusCode);

        var ok = await admin.PutAsJsonAsync($"/api/users/{user.Id}", new UpdateUserRequest("Test", "Účet", app.Ids.NoPermRole, null, null, true, "reset-heslo-2026"));
        Assert.Equal(HttpStatusCode.OK, ok.StatusCode);
        Assert.True(await app.DbAsync(db => Task.FromResult(db.Users.Single(u => u.Id == user.Id).MustChangePassword)));
    }

    [Fact]
    public async Task A_new_login_must_change_the_password_before_anything_else_then_works_normally()
    {
        var admin = await app.LoginAsync("admin");
        var (userName, _) = await CreateUserAsync(admin, clearMustChange: false);
        var client = await app.LoginAsync(userName, Initial);

        // Everything except me / password / logout is refused with a machine-readable code.
        var blocked = await client.GetAsync("/api/series");
        Assert.Equal(HttpStatusCode.Forbidden, blocked.StatusCode);
        Assert.Contains("PasswordChangeRequired", await blocked.Content.ReadAsStringAsync());
        Assert.Equal(HttpStatusCode.Forbidden, (await client.PutAsJsonAsync("/api/auth/me/preferences", new UpdatePreferencesRequest("kanban"))).StatusCode);
        var me = await ApiFactory.Read<MeDto>(await client.GetAsync("/api/auth/me"));
        Assert.True(me.MustChangePassword);

        // Wrong current password, same password, too short: all 400 (never 401: the SPA would log out).
        Assert.Equal(HttpStatusCode.BadRequest, (await client.PostAsJsonAsync("/api/auth/password", new ChangePasswordRequest("špatné-heslo-1", Own))).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await client.PostAsJsonAsync("/api/auth/password", new ChangePasswordRequest(Initial, Initial))).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await client.PostAsJsonAsync("/api/auth/password", new ChangePasswordRequest(Initial, "short"))).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await client.GetAsync("/api/series")).StatusCode);

        Assert.Equal(HttpStatusCode.NoContent, (await client.PostAsJsonAsync("/api/auth/password", new ChangePasswordRequest(Initial, Own))).StatusCode);

        // The same browser session carries on (re-signed in), the gate is gone, the old password is not valid any more.
        Assert.False((await ApiFactory.Read<MeDto>(await client.GetAsync("/api/auth/me"))).MustChangePassword);
        Assert.Equal(HttpStatusCode.OK, (await client.GetAsync("/api/auth/me")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await app.CreateClient().PostAsJsonAsync("/api/auth/login", new LoginRequest(userName, Initial))).StatusCode);
        var again = await app.LoginAsync(userName, Own);
        Assert.False((await ApiFactory.Read<MeDto>(await again.GetAsync("/api/auth/me"))).MustChangePassword);

        // Recorded without the value.
        var events = await app.EventsAsync(q => q.Where(e => e.EntityType == "User" && e.Type == "UserUpdated"));
        Assert.DoesNotContain(events, e => e.Payload.Contains(Own) || e.Payload.Contains(Initial));
    }

    [Fact]
    public async Task Self_service_change_works_for_everybody_and_ends_the_other_sessions()
    {
        var admin = await app.LoginAsync("admin");
        var (userName, _) = await CreateUserAsync(admin, clearMustChange: true);
        var first = await app.LoginAsync(userName, Initial);
        var second = await app.LoginAsync(userName, Initial);
        Assert.Equal(HttpStatusCode.OK, (await second.GetAsync("/api/auth/me")).StatusCode);

        Assert.Equal(HttpStatusCode.NoContent, (await first.PostAsJsonAsync("/api/auth/password", new ChangePasswordRequest(Initial, Own))).StatusCode);

        Assert.Equal(HttpStatusCode.OK, (await first.GetAsync("/api/auth/me")).StatusCode);          // the one that changed it stays
        Assert.Equal(HttpStatusCode.Unauthorized, (await second.GetAsync("/api/auth/me")).StatusCode); // the stale stamp is rejected
    }

    [Fact]
    public async Task Deactivating_a_user_gives_the_next_request_a_401()
    {
        var admin = await app.LoginAsync("admin");
        var (userName, user) = await CreateUserAsync(admin, clearMustChange: true);
        var client = await app.LoginAsync(userName, Initial);
        Assert.Equal(HttpStatusCode.OK, (await client.GetAsync("/api/auth/me")).StatusCode);

        var off = await admin.PutAsJsonAsync($"/api/users/{user.Id}", new UpdateUserRequest("Test", "Účet", app.Ids.NoPermRole, null, null, false, null));
        Assert.Equal(HttpStatusCode.OK, off.StatusCode);

        Assert.Equal(HttpStatusCode.Unauthorized, (await client.GetAsync("/api/auth/me")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await client.GetAsync("/api/series")).StatusCode);
    }

    [Fact]
    public async Task An_admin_reset_signs_the_person_out_everywhere()
    {
        var admin = await app.LoginAsync("admin");
        var (userName, user) = await CreateUserAsync(admin, clearMustChange: true);
        var client = await app.LoginAsync(userName, Initial);

        await admin.PutAsJsonAsync($"/api/users/{user.Id}", new UpdateUserRequest("Test", "Účet", app.Ids.NoPermRole, null, null, true, "reset-heslo-2026"));

        Assert.Equal(HttpStatusCode.Unauthorized, (await client.GetAsync("/api/auth/me")).StatusCode);
        var fresh = await app.LoginAsync(userName, "reset-heslo-2026");
        Assert.True((await ApiFactory.Read<MeDto>(await fresh.GetAsync("/api/auth/me"))).MustChangePassword);
    }

    [Fact]
    public async Task Idle_timeout_is_30_minutes_by_default_and_configurable()
    {
        static TimeSpan Timeout(WebApplicationFactory<Program> f) =>
            f.Services.GetRequiredService<IOptionsMonitor<CookieAuthenticationOptions>>().Get(IdentityConstants.ApplicationScheme).ExpireTimeSpan;

        Assert.Equal(TimeSpan.FromMinutes(30), Timeout(app));
        using var short5 = app.WithWebHostBuilder(b => b.UseSetting("Auth:IdleTimeoutMinutes", "5"));
        Assert.Equal(TimeSpan.FromMinutes(5), Timeout(short5));
    }
}
