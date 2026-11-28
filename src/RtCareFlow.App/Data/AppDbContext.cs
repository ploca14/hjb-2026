using Microsoft.AspNetCore.Identity.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore;
using RtCareFlow.App.Domain;

namespace RtCareFlow.App.Data;

/// <summary>
/// The single EF Core context. Identity tables use IdentityUserContext (no Identity roles):
/// app roles are our own Role/RolePermission tables. Lane A owns this file.
/// </summary>
public class AppDbContext(DbContextOptions<AppDbContext> options) : IdentityUserContext<User, int>(options)
{
    public DbSet<Patient> Patients => Set<Patient>();
    public DbSet<Series> Series => Set<Series>();
    public DbSet<Course> Courses => Set<Course>();
    public DbSet<Site> Sites => Set<Site>();
    public DbSet<Technique> Techniques => Set<Technique>();
    public DbSet<Machine> Machines => Set<Machine>();
    public DbSet<Role> Roles => Set<Role>();
    public DbSet<RolePermission> RolePermissions => Set<RolePermission>();
    public DbSet<WorkflowStepDefinition> StepDefinitions => Set<WorkflowStepDefinition>();
    public DbSet<WorkflowStepState> StepStates => Set<WorkflowStepState>();
    public DbSet<IntakeRecord> IntakeRecords => Set<IntakeRecord>();
    public DbSet<IntakeBatch> IntakeBatches => Set<IntakeBatch>();
    public DbSet<EventRecord> Events => Set<EventRecord>();
    public DbSet<OutboxMessage> OutboxMessages => Set<OutboxMessage>();
    public DbSet<DataIssue> DataIssues => Set<DataIssue>();
    public DbSet<LegacyImportRun> LegacyImportRuns => Set<LegacyImportRun>();

    protected override void ConfigureConventions(ModelConfigurationBuilder builder)
    {
        // Every enum is stored as its name.
        builder.Properties<Enum>().HaveConversion<string>().HaveMaxLength(40);
    }

    protected override void OnModelCreating(ModelBuilder b)
    {
        base.OnModelCreating(b);
        b.ApplyConfigurationsFromAssembly(typeof(AppDbContext).Assembly);
    }
}
