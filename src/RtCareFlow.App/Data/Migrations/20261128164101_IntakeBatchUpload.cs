using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace RtCareFlow.App.Data.Migrations
{
    /// <inheritdoc />
    public partial class IntakeBatchUpload : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "Source",
                table: "IntakeBatches",
                type: "nvarchar(40)",
                maxLength: 40,
                nullable: false,
                // Every batch before this migration came from the folder watcher.
                defaultValue: "CsvFolder");

            migrationBuilder.AddColumn<int>(
                name: "UploadedByUserId",
                table: "IntakeBatches",
                type: "int",
                nullable: true);

            migrationBuilder.CreateIndex(
                name: "IX_IntakeBatches_UploadedByUserId",
                table: "IntakeBatches",
                column: "UploadedByUserId");

            migrationBuilder.AddForeignKey(
                name: "FK_IntakeBatches_Users_UploadedByUserId",
                table: "IntakeBatches",
                column: "UploadedByUserId",
                principalTable: "Users",
                principalColumn: "Id",
                onDelete: ReferentialAction.Restrict);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropForeignKey(
                name: "FK_IntakeBatches_Users_UploadedByUserId",
                table: "IntakeBatches");

            migrationBuilder.DropIndex(
                name: "IX_IntakeBatches_UploadedByUserId",
                table: "IntakeBatches");

            migrationBuilder.DropColumn(
                name: "Source",
                table: "IntakeBatches");

            migrationBuilder.DropColumn(
                name: "UploadedByUserId",
                table: "IntakeBatches");
        }
    }
}
