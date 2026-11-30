using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace RtCareFlow.App.Data.Migrations
{
    /// <inheritdoc />
    public partial class SoftDeletePatientsAndFilteredIndexes : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_Series_PatientId_Number",
                table: "Series");

            migrationBuilder.DropIndex(
                name: "IX_Patients_BirthNumber",
                table: "Patients");

            migrationBuilder.AddColumn<bool>(
                name: "IsDeleted",
                table: "Patients",
                type: "bit",
                nullable: false,
                defaultValue: false);

            migrationBuilder.CreateIndex(
                name: "IX_Series_PatientId_Number",
                table: "Series",
                columns: new[] { "PatientId", "Number" },
                unique: true,
                filter: "[HasOpenDataIssue] = 0 AND [IsDeleted] = 0");

            migrationBuilder.CreateIndex(
                name: "IX_Patients_BirthNumber",
                table: "Patients",
                column: "BirthNumber",
                unique: true,
                filter: "[IsDeleted] = 0");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_Series_PatientId_Number",
                table: "Series");

            migrationBuilder.DropIndex(
                name: "IX_Patients_BirthNumber",
                table: "Patients");

            migrationBuilder.DropColumn(
                name: "IsDeleted",
                table: "Patients");

            migrationBuilder.CreateIndex(
                name: "IX_Series_PatientId_Number",
                table: "Series",
                columns: new[] { "PatientId", "Number" },
                unique: true,
                filter: "[HasOpenDataIssue] = 0");

            migrationBuilder.CreateIndex(
                name: "IX_Patients_BirthNumber",
                table: "Patients",
                column: "BirthNumber",
                unique: true);
        }
    }
}
