using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using RtCareFlow.App.Data;
using RtCareFlow.App.Domain;
using RtCareFlow.App.Events;
using RtCareFlow.App.Features.Shared;

namespace RtCareFlow.App.Auth;

/// <summary>Users and roles (admin screens). Every change writes UserCreated/UserUpdated/RoleCreated/RoleUpdated/RoleDeleted.</summary>
public sealed class UserAdminService(
    AppDbContext db,
    IEventLog events,
    UserManager<User> users,
    IAppClock clock)
{
    // ---- users ----

    public async Task<List<UserDto>> ListUsersAsync(CancellationToken ct = default) =>
        (await db.Users.AsNoTracking().Include(u => u.Role).OrderBy(u => u.LastName).ThenBy(u => u.FirstName).ToListAsync(ct))
        .Select(ToDto).ToList();

    public async Task<UserDto> GetUserAsync(int id, CancellationToken ct = default) =>
        ToDto(await db.Users.AsNoTracking().Include(u => u.Role).FirstOrDefaultAsync(u => u.Id == id, ct)
              ?? throw ErrorCodes.NotFoundError("Uživatel"));

    public async Task<UserDto> CreateUserAsync(CreateUserRequest req, CancellationToken ct = default)
    {
        Require(!string.IsNullOrWhiteSpace(req.FirstName) || !string.IsNullOrWhiteSpace(req.LastName), "Jméno nebo příjmení je povinné.");
        await RequireRoleAsync(req.RoleId, ct);
        var userName = string.IsNullOrWhiteSpace(req.UserName) ? null : req.UserName.Trim();
        if (userName is not null)
        {
            Require(!string.IsNullOrWhiteSpace(req.Password), $"Uživatel, který se přihlašuje, musí mít heslo (alespoň {AuthModule.MinPasswordLength} znaků).");
            await RequireFreeUserNameAsync(userName, null, ct);
        }

        var user = new User
        {
            FirstName = req.FirstName?.Trim() ?? "",
            LastName = req.LastName?.Trim() ?? "",
            RoleId = req.RoleId,
            UserName = userName,
            NormalizedUserName = userName?.ToUpperInvariant(),
            Email = Blank(req.Email),
            NormalizedEmail = Blank(req.Email)?.ToUpperInvariant(),
            EmailConfirmed = req.Email is not null,
            ExternalId = Blank(req.ExternalId),
            IsActive = true,
            SecurityStamp = Guid.NewGuid().ToString("N"),
            CreatedAt = clock.UtcNow,
        };
        if (userName is not null) await SetPasswordAsync(user, req.Password!, mustChange: true); // an admin chose it: the person changes it at the first login

        await using var tx = await db.Database.BeginTransactionAsync(ct);
        db.Users.Add(user);
        await db.SaveChangesAsync(ct);
        events.Append(EventTypes.UserCreated, nameof(User), user.Id, changes:
        [
            new FieldChange("firstName", null, user.FirstName),
            new FieldChange("lastName", null, user.LastName),
            new FieldChange("userName", null, user.UserName),
            new FieldChange("email", null, user.Email),
            new FieldChange("roleId", null, user.RoleId),
            new FieldChange("externalId", null, user.ExternalId),
        ]);
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return await GetUserAsync(user.Id, ct);
    }

    public async Task<UserDto> UpdateUserAsync(int id, UpdateUserRequest req, CancellationToken ct = default)
    {
        var user = await db.Users.FirstOrDefaultAsync(u => u.Id == id, ct) ?? throw ErrorCodes.NotFoundError("Uživatel");
        await RequireRoleAsync(req.RoleId, ct);
        var changes = new List<FieldChange>();
        Set(changes, "firstName", user.FirstName, req.FirstName?.Trim() ?? "", v => user.FirstName = v);
        Set(changes, "lastName", user.LastName, req.LastName?.Trim() ?? "", v => user.LastName = v);
        Set(changes, "roleId", user.RoleId, req.RoleId, v => user.RoleId = v);
        Set(changes, "email", user.Email, Blank(req.Email), v => { user.Email = v; user.NormalizedEmail = v?.ToUpperInvariant(); });
        Set(changes, "externalId", user.ExternalId, Blank(req.ExternalId), v => user.ExternalId = v);
        var wasActive = user.IsActive;
        Set(changes, "isActive", user.IsActive, req.IsActive, v => user.IsActive = v);
        // Deactivating signs the person out of every session at once (SessionValidator compares the stamp).
        if (wasActive && !req.IsActive) user.SecurityStamp = Guid.NewGuid().ToString("N");
        if (!string.IsNullOrEmpty(req.Password))
        {
            Require(user.UserName is not null, "Uživatel bez přihlašovacího jména nemůže mít heslo.");
            await SetPasswordAsync(user, req.Password, mustChange: true);
            user.AccessFailedCount = 0; // a reset also unlocks the account
            user.LockoutEnd = null;
            changes.Add(new FieldChange("password", null, "(změněno)")); // never the value
        }
        if (changes.Count == 0) return await GetUserAsync(id, ct);

        user.UpdatedAt = clock.UtcNow;
        events.Append(EventTypes.UserUpdated, nameof(User), user.Id, changes: changes);
        await db.SaveChangesAsync(ct);
        return await GetUserAsync(id, ct);
    }

    /// <summary>
    /// Self-service change (current + new). Clears the forced-change flag and rotates the security stamp, so the
    /// person's other sessions end. A wrong current password is a 400 (not 401: the UI would take it for an expired session).
    /// </summary>
    public async Task ChangeOwnPasswordAsync(int userId, string? current, string? next, CancellationToken ct = default)
    {
        var user = await db.Users.FirstOrDefaultAsync(u => u.Id == userId && u.IsActive, ct) ?? throw ErrorCodes.NotFoundError("Uživatel");
        Require(user.PasswordHash is not null, "Tento účet nemá nastavené heslo.");
        if (await users.IsLockedOutAsync(user))
            throw new DomainException(ErrorCodes.Validation, "Účet je dočasně zamčený kvůli opakovaným chybným pokusům. Zkuste to za pár minut.");
        if (string.IsNullOrEmpty(current) || !await users.CheckPasswordAsync(user, current))
        {
            await users.AccessFailedAsync(user);
            throw new DomainException(ErrorCodes.Validation, "Současné heslo není správné.");
        }
        Require(current != next, "Nové heslo musí být jiné než současné.");
        await SetPasswordAsync(user, next ?? "", mustChange: false);
        user.AccessFailedCount = 0;
        user.UpdatedAt = clock.UtcNow;
        events.Append(EventTypes.UserUpdated, nameof(User), user.Id, changes: [new FieldChange("password", null, "(změněno)")]);
        await db.SaveChangesAsync(ct);
    }

    /// <summary>
    /// The one way to set a password: runs Identity's password validators (min. 12 characters), hashes, rotates the
    /// security stamp and sets or clears <see cref="User.MustChangePassword"/>. Does not save.
    /// </summary>
    private async Task SetPasswordAsync(User user, string password, bool mustChange)
    {
        var errors = new List<string>();
        foreach (var validator in users.PasswordValidators)
        {
            var result = await validator.ValidateAsync(users, user, password);
            if (!result.Succeeded) errors.AddRange(result.Errors.Select(e => e.Description));
        }
        if (errors.Count > 0) throw new DomainException(ErrorCodes.Validation, string.Join(" ", errors));
        user.PasswordHash = users.PasswordHasher.HashPassword(user, password);
        user.SecurityStamp = Guid.NewGuid().ToString("N");
        user.MustChangePassword = mustChange;
    }

    // ---- roles ----

    public async Task<List<RoleDto>> ListRolesAsync(CancellationToken ct = default)
    {
        var counts = await db.Users.GroupBy(u => u.RoleId).Select(g => new { g.Key, Count = g.Count() })
            .ToDictionaryAsync(x => x.Key, x => x.Count, ct);
        return (await db.Roles.AsNoTracking().Include(r => r.Permissions).OrderBy(r => r.Id).ToListAsync(ct))
            .Select(r => ToDto(r, counts.GetValueOrDefault(r.Id))).ToList();
    }

    public async Task<RoleDto> GetRoleAsync(int id, CancellationToken ct = default) =>
        (await ListRolesAsync(ct)).FirstOrDefault(r => r.Id == id) ?? throw ErrorCodes.NotFoundError("Role");

    public async Task<RoleDto> CreateRoleAsync(SaveRoleRequest req, CancellationToken ct = default)
    {
        var name = req.Name?.Trim() ?? "";
        Require(name.Length > 0 && !string.IsNullOrWhiteSpace(req.DisplayName), "Kód i název role jsou povinné.");
        RequireRoleCode(name);
        RequireDisplayName(req.DisplayName);
        var perms = ValidPermissions(req.Permissions);
        if (await db.Roles.AnyAsync(r => r.Name == name, ct))
            throw new DomainException(ErrorCodes.RoleNameTaken, $"Role s kódem {name} už existuje.");

        var role = new Role
        {
            Name = name,
            DisplayName = req.DisplayName.Trim(),
            Description = Blank(req.Description),
            Permissions = perms.Select(p => new RolePermission { Permission = p }).ToList(),
        };
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        db.Roles.Add(role);
        await db.SaveChangesAsync(ct);
        events.Append(EventTypes.RoleCreated, nameof(Role), role.Id,
            changes:
            [
                new FieldChange("name", null, role.Name),
                new FieldChange("displayName", null, role.DisplayName),
                new FieldChange("description", null, role.Description),
                new FieldChange("permissions", null, string.Join(",", perms)),
            ],
            data: new { added = perms, removed = Array.Empty<string>() });
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return await GetRoleAsync(role.Id, ct);
    }

    public async Task<RoleDto> UpdateRoleAsync(int id, SaveRoleRequest req, CancellationToken ct = default)
    {
        var role = await db.Roles.Include(r => r.Permissions).FirstOrDefaultAsync(r => r.Id == id, ct)
                   ?? throw ErrorCodes.NotFoundError("Role");
        var name = req.Name?.Trim() ?? "";
        Require(name.Length > 0 && !string.IsNullOrWhiteSpace(req.DisplayName), "Kód i název role jsou povinné.");
        if (role.IsSystem && name != role.Name)
            throw new DomainException(ErrorCodes.SystemRole, "Kód systémové role nelze změnit.");
        if (name != role.Name) RequireRoleCode(name); // an existing code that predates the rule may stay
        RequireDisplayName(req.DisplayName);
        if (name != role.Name && await db.Roles.AnyAsync(r => r.Name == name && r.Id != id, ct))
            throw new DomainException(ErrorCodes.RoleNameTaken, $"Role s kódem {name} už existuje.");

        var perms = ValidPermissions(req.Permissions);
        var current = role.Permissions.Select(p => p.Permission).OrderBy(p => p, StringComparer.Ordinal).ToList();
        var added = perms.Except(current).ToList();
        var removed = current.Except(perms).ToList();

        var changes = new List<FieldChange>();
        Set(changes, "name", role.Name, name, v => role.Name = v);
        Set(changes, "displayName", role.DisplayName, req.DisplayName.Trim(), v => role.DisplayName = v);
        Set(changes, "description", role.Description, Blank(req.Description), v => role.Description = v);
        if (added.Count > 0 || removed.Count > 0)
        {
            changes.Add(new FieldChange("permissions", string.Join(",", current), string.Join(",", perms)));
            role.Permissions.RemoveAll(p => removed.Contains(p.Permission));
            role.Permissions.AddRange(added.Select(p => new RolePermission { RoleId = role.Id, Permission = p }));
        }
        if (changes.Count == 0) return await GetRoleAsync(id, ct);

        events.Append(EventTypes.RoleUpdated, nameof(Role), role.Id, changes: changes, data: new { added, removed });
        await db.SaveChangesAsync(ct);
        return await GetRoleAsync(id, ct);
    }

    /// <summary>
    /// Deletes a custom role with its permission rows. Refused (409) for a system role, a role that any user has
    /// (active or not, with or without a login) and a role a workflow step is responsible for.
    /// </summary>
    public async Task DeleteRoleAsync(int id, CancellationToken ct = default)
    {
        var role = await db.Roles.Include(r => r.Permissions).FirstOrDefaultAsync(r => r.Id == id, ct)
                   ?? throw ErrorCodes.NotFoundError("Role");
        if (role.IsSystem)
            throw new DomainException(ErrorCodes.SystemRole, "Systémovou roli nelze smazat.");
        var userCount = await db.Users.CountAsync(u => u.RoleId == id, ct);
        if (userCount > 0)
            throw new DomainException(ErrorCodes.RoleInUse, RoleHasUsersMessage(userCount));
        var step = await db.StepDefinitions.AsNoTracking().Where(d => d.ResponsibleRole == role.Name)
            .OrderBy(d => d.Order).Select(d => d.DisplayName).FirstOrDefaultAsync(ct);
        if (step is not null)
            throw new DomainException(ErrorCodes.RoleInUse, $"Role odpovídá za krok {step}, proto ji nelze smazat.");

        var perms = role.Permissions.Select(p => p.Permission).OrderBy(p => p, StringComparer.Ordinal).ToList();
        db.Roles.Remove(role); // RolePermissions go with it (cascade)
        events.Append(EventTypes.RoleDeleted, nameof(Role), role.Id,
            changes:
            [
                new FieldChange("name", role.Name, null),
                new FieldChange("displayName", role.DisplayName, null),
                new FieldChange("description", role.Description, null),
                new FieldChange("permissions", string.Join(",", perms), null),
            ],
            data: new { name = role.Name, displayName = role.DisplayName, permissions = perms });
        try
        {
            await db.SaveChangesAsync(ct);
        }
        catch (DbUpdateException)
        {
            // a user got the role between the check and the delete (Users.RoleId is ON DELETE RESTRICT)
            var now = await db.Users.CountAsync(u => u.RoleId == id, ct);
            if (now == 0) throw;
            throw new DomainException(ErrorCodes.RoleInUse, RoleHasUsersMessage(now));
        }
    }

    /// <summary>„Roli má přiřazeného 1 uživatele / přiřazené 3 uživatele / přiřazených 5 uživatelů.“</summary>
    private static string RoleHasUsersMessage(int n)
    {
        var (adj, noun, them) = n switch
        {
            1 => ("přiřazeného", "uživatele", "ho"),
            >= 2 and <= 4 => ("přiřazené", "uživatele", "je"),
            _ => ("přiřazených", "uživatelů", "je"),
        };
        return $"Roli má {adj} {n} {noun}. Nejdřív {them} přesuňte do jiné role.";
    }

    // ---- helpers ----

    /// <summary>
    /// Role code rule: ASCII letters, optionally split by single hyphens (<c>Nurse</c>, <c>senior-physicist</c>), max 50.
    /// Case is kept as typed (the system codes are PascalCase: <c>MedicalPhysicist</c>); uniqueness ignores case.
    /// </summary>
    public static readonly System.Text.RegularExpressions.Regex RoleCodePattern =
        new("^[A-Za-z]+(-[A-Za-z]+)*$", System.Text.RegularExpressions.RegexOptions.CultureInvariant);

    public const int RoleCodeMaxLength = 50;

    private static void RequireRoleCode(string code)
    {
        if (code.Length > RoleCodeMaxLength || !RoleCodePattern.IsMatch(code))
            throw new DomainException(ErrorCodes.InvalidRoleCode,
                $"Kód role smí obsahovat jen písmena bez diakritiky a pomlčky mezi nimi (např. Nurse nebo senior-physicist), nejvýš {RoleCodeMaxLength} znaků.");
    }

    private static void RequireDisplayName(string displayName) =>
        Require(displayName.Trim().Length <= 100, "Název role může mít nejvýš 100 znaků.");

    private static List<string> ValidPermissions(IReadOnlyList<string>? requested)
    {
        var known = Permissions.All.Select(p => p.Code).ToHashSet();
        var list = (requested ?? []).Distinct().OrderBy(p => p, StringComparer.Ordinal).ToList();
        var unknown = list.Where(p => !known.Contains(p)).ToList();
        if (unknown.Count > 0)
            throw new DomainException(ErrorCodes.InvalidPermission, "Neznámé oprávnění: " + string.Join(", ", unknown));
        return list;
    }

    private async Task RequireRoleAsync(int roleId, CancellationToken ct)
    {
        if (!await db.Roles.AnyAsync(r => r.Id == roleId, ct))
            throw new DomainException(ErrorCodes.InvalidReference, "Role neexistuje.");
    }

    private async Task RequireFreeUserNameAsync(string userName, int? exceptId, CancellationToken ct)
    {
        var normalized = userName.ToUpperInvariant();
        if (await db.Users.AnyAsync(u => u.NormalizedUserName == normalized && u.Id != exceptId, ct))
            throw new DomainException(ErrorCodes.UserNameTaken, $"Přihlašovací jméno {userName} už existuje.");
    }

    private static void Require(bool condition, string message)
    {
        if (!condition) throw new DomainException(ErrorCodes.Validation, message);
    }

    private static string? Blank(string? s) => string.IsNullOrWhiteSpace(s) ? null : s.Trim();

    private static void Set<T>(List<FieldChange> changes, string field, T old, T value, Action<T> apply)
    {
        if (EqualityComparer<T>.Default.Equals(old, value)) return;
        changes.Add(new FieldChange(field, old, value));
        apply(value);
    }

    public static UserDto ToDto(User u) => new(u.Id, u.UserName, u.FirstName, u.LastName, u.DisplayName, u.Email,
        u.RoleId, u.Role.Name, u.Role.DisplayName, u.ExternalId, u.IsActive, u.PasswordHash is not null && u.UserName is not null,
        u.LegacyKey);

    private static RoleDto ToDto(Role r, int userCount) => new(r.Id, r.Name, r.DisplayName, r.Description, r.IsSystem,
        r.Permissions.Select(p => p.Permission).OrderBy(p => p, StringComparer.Ordinal).ToList(), userCount);
}
