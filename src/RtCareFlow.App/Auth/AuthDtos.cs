namespace RtCareFlow.App.Auth;

public record LoginRequest(string UserName, string Password);

/// <summary>Self-service password change; the new password needs at least 12 characters.</summary>
public record ChangePasswordRequest(string CurrentPassword, string NewPassword);

public record MeDto(
    int Id,
    string UserName,
    string DisplayName,
    string FirstName,
    string LastName,
    int RoleId,
    string RoleName,
    string RoleDisplayName,
    IReadOnlyList<string> Permissions,
    string? PreferredView,
    DateOnly Today,
    bool MustChangePassword);

/// <param name="PreferredView">"overview" | "classic" | "kanban"</param>
public record UpdatePreferencesRequest(string? PreferredView);

public record UserDto(
    int Id,
    string? UserName,
    string FirstName,
    string LastName,
    string DisplayName,
    string? Email,
    int RoleId,
    string RoleName,
    string RoleDisplayName,
    string? ExternalId,
    bool IsActive,
    bool CanLogin,
    string? LegacyKey);

/// <summary>UserName + Password null → a person without a login (e.g. a legacy physician).</summary>
public record CreateUserRequest(
    string FirstName,
    string LastName,
    int RoleId,
    string? UserName,
    string? Password,
    string? Email,
    string? ExternalId);

/// <summary>Password null → unchanged.</summary>
public record UpdateUserRequest(
    string FirstName,
    string LastName,
    int RoleId,
    string? Email,
    string? ExternalId,
    bool IsActive,
    string? Password);

public record RoleDto(
    int Id,
    string Name,
    string DisplayName,
    string? Description,
    bool IsSystem,
    IReadOnlyList<string> Permissions,
    int UserCount);

public record SaveRoleRequest(string Name, string DisplayName, string? Description, IReadOnlyList<string> Permissions);

public record PermissionDto(string Code, string Group, string DisplayName);
