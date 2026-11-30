using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using RtCareFlow.App.Domain;

namespace RtCareFlow.App.Data;

// Hard constraints only for what is always true: FKs, unique birth number, numbers ≥ 1.
// Business rules are app validation + DataIssue rows, never constraints.

public class PatientConfiguration : IEntityTypeConfiguration<Patient>
{
    public void Configure(EntityTypeBuilder<Patient> e)
    {
        e.ToTable("Patients");
        e.Property(x => x.BirthNumber).HasMaxLength(10).IsUnicode(false).IsRequired();
        e.Property(x => x.IsDeleted).HasDefaultValue(false);
        e.Property(x => x.RowVersion).IsRowVersion();
        e.HasIndex(x => x.BirthNumber).IsUnique().HasFilter("[IsDeleted] = 0");
        e.Property(x => x.LastName).HasMaxLength(100).IsRequired();
        e.Property(x => x.FirstName).HasMaxLength(100).IsRequired();
    }
}

public class SeriesConfiguration : IEntityTypeConfiguration<Series>
{
    public void Configure(EntityTypeBuilder<Series> e)
    {
        e.ToTable("Series", t => t.HasCheckConstraint("CK_Series_Number", "[Number] >= 1"));
        e.HasOne(x => x.Patient).WithMany(p => p.Series).HasForeignKey(x => x.PatientId).OnDelete(DeleteBehavior.Restrict);
        e.Property(x => x.LegacyCode).HasMaxLength(255);
        e.Property(x => x.RowVersion).IsRowVersion();
        e.Property(x => x.IsArchived).HasDefaultValue(false);
        e.Property(x => x.IsDeleted).HasDefaultValue(false);
        e.HasIndex(x => new { x.PatientId, x.Number }).IsUnique().HasFilter("[HasOpenDataIssue] = 0 AND [IsDeleted] = 0");
        e.HasIndex(x => x.StartDate);
        e.Ignore(x => x.Code);
    }
}

public class CourseConfiguration : IEntityTypeConfiguration<Course>
{
    public void Configure(EntityTypeBuilder<Course> e)
    {
        e.ToTable("Courses", t => t.HasCheckConstraint("CK_Courses_Number", "[Number] >= 1"));
        e.HasOne(x => x.Series).WithMany(s => s.Courses).HasForeignKey(x => x.SeriesId).OnDelete(DeleteBehavior.Restrict);
        e.HasOne(x => x.Site).WithMany().HasForeignKey(x => x.SiteId).OnDelete(DeleteBehavior.Restrict);
        e.HasOne(x => x.Technique).WithMany().HasForeignKey(x => x.TechniqueId).OnDelete(DeleteBehavior.Restrict);
        e.HasOne(x => x.Machine).WithMany().HasForeignKey(x => x.MachineId).OnDelete(DeleteBehavior.Restrict);
        e.Property(x => x.LegacyCode).HasMaxLength(255);
        e.Property(x => x.RowVersion).IsRowVersion();
        e.HasIndex(x => new { x.SeriesId, x.Number }).IsUnique().HasFilter("[HasOpenDataIssue] = 0 AND [IsActive] = 1");
    }
}

public class SiteConfiguration : IEntityTypeConfiguration<Site>
{
    public void Configure(EntityTypeBuilder<Site> e)
    {
        e.ToTable("Sites");
        e.Property(x => x.Name).HasMaxLength(100).IsRequired();
        e.Property(x => x.ExternalId).HasMaxLength(50);
    }
}

public class TechniqueConfiguration : IEntityTypeConfiguration<Technique>
{
    public void Configure(EntityTypeBuilder<Technique> e)
    {
        e.ToTable("Techniques");
        e.Property(x => x.Name).HasMaxLength(100).IsRequired();
        e.Property(x => x.ExternalId).HasMaxLength(50);
    }
}

public class MachineConfiguration : IEntityTypeConfiguration<Machine>
{
    public void Configure(EntityTypeBuilder<Machine> e)
    {
        e.ToTable("Machines");
        e.Property(x => x.Name).HasMaxLength(100).IsRequired();
        e.Property(x => x.ExternalId).HasMaxLength(50);
    }
}

public class UserConfiguration : IEntityTypeConfiguration<User>
{
    public void Configure(EntityTypeBuilder<User> e)
    {
        e.ToTable("Users");
        e.Property(x => x.FirstName).HasMaxLength(100).IsRequired();
        e.Property(x => x.LastName).HasMaxLength(100).IsRequired();
        e.Property(x => x.ExternalId).HasMaxLength(50);
        e.Property(x => x.PreferredView).HasMaxLength(20);
        e.Property(x => x.NotificationChannel).HasMaxLength(20);
        e.Property(x => x.LegacyKey).HasMaxLength(30);
        e.HasIndex(x => x.LegacyKey).IsUnique().HasFilter("[LegacyKey] IS NOT NULL");
        e.HasOne(x => x.Role).WithMany().HasForeignKey(x => x.RoleId).OnDelete(DeleteBehavior.Restrict);
        e.Ignore(x => x.DisplayName);
    }
}

public class RoleConfiguration : IEntityTypeConfiguration<Role>
{
    public void Configure(EntityTypeBuilder<Role> e)
    {
        e.ToTable("Roles");
        e.Property(x => x.Name).HasMaxLength(50).IsRequired();
        e.HasIndex(x => x.Name).IsUnique();
        e.Property(x => x.DisplayName).HasMaxLength(100).IsRequired();
        e.HasMany(x => x.Permissions).WithOne().HasForeignKey(x => x.RoleId).OnDelete(DeleteBehavior.Cascade);
    }
}

public class RolePermissionConfiguration : IEntityTypeConfiguration<RolePermission>
{
    public void Configure(EntityTypeBuilder<RolePermission> e)
    {
        e.ToTable("RolePermissions");
        e.HasKey(x => new { x.RoleId, x.Permission });
        e.Property(x => x.Permission).HasMaxLength(60).IsUnicode(false);
    }
}

public class WorkflowStepDefinitionConfiguration : IEntityTypeConfiguration<WorkflowStepDefinition>
{
    public void Configure(EntityTypeBuilder<WorkflowStepDefinition> e)
    {
        e.ToTable("WorkflowStepDefinitions");
        e.HasKey(x => x.Step);
        e.Property(x => x.DisplayName).HasMaxLength(100);
        e.Property(x => x.ShortCode).HasMaxLength(5);
        e.Property(x => x.ResponsibleRole).HasMaxLength(50);
    }
}

public class WorkflowStepStateConfiguration : IEntityTypeConfiguration<WorkflowStepState>
{
    public void Configure(EntityTypeBuilder<WorkflowStepState> e)
    {
        e.ToTable("WorkflowStepStates");
        e.Property(x => x.RowVersion).IsRowVersion();
        e.HasOne(x => x.Series).WithMany(s => s.Steps).HasForeignKey(x => x.SeriesId).OnDelete(DeleteBehavior.Restrict);
        e.HasOne(x => x.Course).WithMany().HasForeignKey(x => x.CourseId).OnDelete(DeleteBehavior.Restrict);
        e.HasOne(x => x.Assignee).WithMany().HasForeignKey(x => x.AssigneeUserId).OnDelete(DeleteBehavior.Restrict);
        e.HasOne(x => x.CompletedBy).WithMany().HasForeignKey(x => x.CompletedByUserId).OnDelete(DeleteBehavior.Restrict);
        e.HasOne<WorkflowStepDefinition>().WithMany().HasForeignKey(x => x.Step).OnDelete(DeleteBehavior.Restrict);
        e.HasIndex(x => new { x.SeriesId, x.Step, x.CourseId });
        e.HasIndex(x => new { x.AssigneeUserId, x.Status });
    }
}

public class IntakeRecordConfiguration : IEntityTypeConfiguration<IntakeRecord>
{
    public void Configure(EntityTypeBuilder<IntakeRecord> e)
    {
        e.ToTable("IntakeRecords");
        e.Property(x => x.SourceSystem).HasMaxLength(100);
        e.Property(x => x.RequestId).HasMaxLength(200);
        e.Property(x => x.IdempotencyKey).HasMaxLength(64).IsUnicode(false);
        e.HasIndex(x => x.IdempotencyKey).IsUnique();
        e.Property(x => x.BirthNumber).HasMaxLength(10).IsUnicode(false);
        e.Property(x => x.LastName).HasMaxLength(100);
        e.Property(x => x.FirstName).HasMaxLength(100);
        e.Property(x => x.CourseCode).HasMaxLength(20);
        e.HasOne(x => x.Batch).WithMany().HasForeignKey(x => x.BatchId).OnDelete(DeleteBehavior.Restrict);
        e.HasIndex(x => x.Status);
    }
}

public class IntakeBatchConfiguration : IEntityTypeConfiguration<IntakeBatch>
{
    public void Configure(EntityTypeBuilder<IntakeBatch> e)
    {
        e.ToTable("IntakeBatches");
        e.Property(x => x.FileName).HasMaxLength(260);
        e.HasOne(x => x.UploadedBy).WithMany().HasForeignKey(x => x.UploadedByUserId).OnDelete(DeleteBehavior.Restrict);
    }
}

public class EventRecordConfiguration : IEntityTypeConfiguration<EventRecord>
{
    public void Configure(EntityTypeBuilder<EventRecord> e)
    {
        e.ToTable("Events");
        e.Property(x => x.Actor).HasMaxLength(200);
        e.Property(x => x.Type).HasMaxLength(60).IsUnicode(false);
        e.Property(x => x.EntityType).HasMaxLength(60).IsUnicode(false);
        e.HasIndex(x => new { x.SeriesId, x.OccurredAt });
        e.HasIndex(x => new { x.EntityType, x.EntityId });
    }
}

public class OutboxMessageConfiguration : IEntityTypeConfiguration<OutboxMessage>
{
    public void Configure(EntityTypeBuilder<OutboxMessage> e)
    {
        e.ToTable("OutboxMessages");
        e.Property(x => x.MessageType).HasMaxLength(80).IsUnicode(false);
        e.HasIndex(x => new { x.Status, x.NextAttemptAt });
        e.HasIndex(x => x.SeriesId);
    }
}

public class NotificationConfiguration : IEntityTypeConfiguration<Notification>
{
    public void Configure(EntityTypeBuilder<Notification> e)
    {
        e.ToTable("Notifications");
        e.Property(x => x.Type).HasMaxLength(40).IsUnicode(false);
        e.Property(x => x.Title).HasMaxLength(200);
        e.Property(x => x.Body).HasMaxLength(1000);
        e.Property(x => x.DedupeKey).HasMaxLength(120).IsUnicode(false);
        e.HasOne(x => x.User).WithMany().HasForeignKey(x => x.UserId).OnDelete(DeleteBehavior.Cascade);
        e.HasIndex(x => new { x.UserId, x.ReadAt, x.Id });
        e.HasIndex(x => x.DedupeKey);
    }
}

public class DataIssueConfiguration : IEntityTypeConfiguration<DataIssue>
{
    public void Configure(EntityTypeBuilder<DataIssue> e)
    {
        e.ToTable("DataIssues");
        e.Property(x => x.EntityType).HasMaxLength(60).IsUnicode(false);
        e.Property(x => x.Rule).HasMaxLength(80).IsUnicode(false);
        e.HasIndex(x => new { x.EntityType, x.EntityId });
        e.HasIndex(x => x.Status);
    }
}

public class PilotSyncRunConfiguration : IEntityTypeConfiguration<PilotSyncRun>
{
    public void Configure(EntityTypeBuilder<PilotSyncRun> e)
    {
        e.ToTable("PilotSyncRuns");
        e.Property(x => x.SourceHash).HasMaxLength(64).IsUnicode(false);
    }
}

public class LegacyImportRunConfiguration : IEntityTypeConfiguration<LegacyImportRun>
{
    public void Configure(EntityTypeBuilder<LegacyImportRun> e) => e.ToTable("LegacyImportRuns");
}
