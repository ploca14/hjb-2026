using Microsoft.EntityFrameworkCore;

namespace RtCareFlow.App.Features.Ai.Widgets;

/// <summary>
/// The AI feature's own tables (schema "ai"), separate from the core model so the feature can be deleted
/// without touching core migrations (AGENTS.md § "AI features").
/// </summary>
public sealed class AiDbContext(DbContextOptions<AiDbContext> options) : DbContext(options)
{
    public DbSet<Widget> Widgets => Set<Widget>();
    public DbSet<DashboardLayout> DashboardLayouts => Set<DashboardLayout>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.HasDefaultSchema("ai");

        modelBuilder.Entity<Widget>(e =>
        {
            e.ToTable("Widgets");
            e.Property(x => x.Title).HasMaxLength(200);
            e.Property(x => x.Explanation).HasMaxLength(1000);
            e.Property(x => x.Prompt).HasMaxLength(4000);
            e.HasIndex(x => x.OwnerUserId);
        });

        modelBuilder.Entity<DashboardLayout>(e =>
        {
            e.ToTable("DashboardLayouts");
            e.HasKey(x => x.UserId);
            e.Property(x => x.UserId).ValueGeneratedNever();
        });
    }
}

/// <summary>A user's AI widget: the SQL Gemini wrote over the <c>widgets</c> views and the Scriban HTML template.</summary>
public sealed class Widget
{
    public int Id { get; set; }
    public int OwnerUserId { get; set; }
    public string Title { get; set; } = "";
    public string Explanation { get; set; } = "";
    public string Prompt { get; set; } = "";
    public string Sql { get; set; } = "";
    public string Template { get; set; } = "";
    public DateTime CreatedAt { get; set; }
    public DateTime UpdatedAt { get; set; }
}

/// <summary>The dashboard grid of one user, as the frontend's layout JSON (card id → position and size).</summary>
public sealed class DashboardLayout
{
    public int UserId { get; set; }
    public string LayoutJson { get; set; } = "{}";
    public DateTime UpdatedAt { get; set; }
}
