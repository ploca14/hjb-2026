using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace RtCareFlow.App.Data.Migrations
{
    /// <inheritdoc />
    public partial class PilotSync : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_Courses_SeriesId_Number",
                table: "Courses");

            migrationBuilder.CreateTable(
                name: "PilotSyncRuns",
                columns: table => new
                {
                    Id = table.Column<int>(type: "int", nullable: false)
                        .Annotation("SqlServer:Identity", "1, 1"),
                    StartedAt = table.Column<DateTime>(type: "datetime2", nullable: false),
                    FinishedAt = table.Column<DateTime>(type: "datetime2", nullable: false),
                    SourceHash = table.Column<string>(type: "varchar(64)", unicode: false, maxLength: 64, nullable: false),
                    SeriesRead = table.Column<int>(type: "int", nullable: false),
                    CoursesRead = table.Column<int>(type: "int", nullable: false),
                    Created = table.Column<int>(type: "int", nullable: false),
                    Updated = table.Column<int>(type: "int", nullable: false),
                    Deleted = table.Column<int>(type: "int", nullable: false),
                    Issues = table.Column<int>(type: "int", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_PilotSyncRuns", x => x.Id);
                });

            migrationBuilder.CreateIndex(
                name: "IX_Courses_SeriesId_Number",
                table: "Courses",
                columns: new[] { "SeriesId", "Number" },
                unique: true,
                filter: "[HasOpenDataIssue] = 0 AND [IsActive] = 1");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "PilotSyncRuns");

            migrationBuilder.DropIndex(
                name: "IX_Courses_SeriesId_Number",
                table: "Courses");

            migrationBuilder.CreateIndex(
                name: "IX_Courses_SeriesId_Number",
                table: "Courses",
                columns: new[] { "SeriesId", "Number" },
                unique: true,
                filter: "[HasOpenDataIssue] = 0");
        }
    }
}
