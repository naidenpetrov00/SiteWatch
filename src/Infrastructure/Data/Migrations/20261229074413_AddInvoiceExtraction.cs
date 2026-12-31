using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Infrastructure.Data.Migrations
{
    /// <inheritdoc />
    public partial class AddInvoiceExtraction : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<int>(
                name: "ExtractionAttempts",
                table: "Invoices",
                type: "int",
                nullable: false,
                defaultValue: 0);

            migrationBuilder.AddColumn<DateTimeOffset>(
                name: "ExtractionLeaseExpiresAt",
                table: "Invoices",
                type: "datetimeoffset",
                nullable: true);

            migrationBuilder.AddColumn<Guid>(
                name: "ExtractionLeaseId",
                table: "Invoices",
                type: "uniqueidentifier",
                nullable: true);

            migrationBuilder.AddColumn<DateTimeOffset>(
                name: "ExtractionNextAttemptAt",
                table: "Invoices",
                type: "datetimeoffset",
                nullable: true);

            migrationBuilder.AddColumn<int>(
                name: "ExtractionStatus",
                table: "Invoices",
                type: "int",
                nullable: false,
                defaultValue: 0);

            migrationBuilder.AddColumn<string>(
                name: "DiscountKind",
                table: "InvoiceLines",
                type: "nvarchar(7)",
                maxLength: 7,
                nullable: true);

            migrationBuilder.CreateIndex(
                name: "IX_Invoices_Status_ExtractionStatus_ExtractionNextAttemptAt",
                table: "Invoices",
                columns: new[] { "Status", "ExtractionStatus", "ExtractionNextAttemptAt" });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_Invoices_Status_ExtractionStatus_ExtractionNextAttemptAt",
                table: "Invoices");

            migrationBuilder.DropColumn(
                name: "ExtractionAttempts",
                table: "Invoices");

            migrationBuilder.DropColumn(
                name: "ExtractionLeaseExpiresAt",
                table: "Invoices");

            migrationBuilder.DropColumn(
                name: "ExtractionLeaseId",
                table: "Invoices");

            migrationBuilder.DropColumn(
                name: "ExtractionNextAttemptAt",
                table: "Invoices");

            migrationBuilder.DropColumn(
                name: "ExtractionStatus",
                table: "Invoices");

            migrationBuilder.DropColumn(
                name: "DiscountKind",
                table: "InvoiceLines");
        }
    }
}
