using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace RtCareFlow.App.Data.Migrations
{
    /// <inheritdoc />
    public partial class NotificationChannelPreference : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "NotificationChannel",
                table: "Users",
                type: "nvarchar(20)",
                maxLength: 20,
                nullable: false,
                defaultValue: "Both"); // existing users keep getting both bell and e-mail
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "NotificationChannel",
                table: "Users");
        }
    }
}
