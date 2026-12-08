using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Infrastructure.Data.Migrations
{
    /// <inheritdoc />
    public partial class AddProposalSupplements : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropPrimaryKey(
                name: "PK_WorkPurchaseLines",
                table: "WorkPurchaseLines");

            migrationBuilder.AddColumn<Guid>(
                name: "Id",
                table: "WorkPurchaseLines",
                type: "uniqueidentifier",
                nullable: false,
                defaultValueSql: "NEWID()");

            migrationBuilder.AddPrimaryKey(
                name: "PK_WorkPurchaseLines",
                table: "WorkPurchaseLines",
                column: "Id");

            migrationBuilder.CreateTable(
                name: "ProposalSupplements",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    ProposalId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    Version = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    Status = table.Column<string>(type: "nvarchar(16)", maxLength: 16, nullable: false),
                    Reason = table.Column<string>(type: "nvarchar(2000)", maxLength: 2000, nullable: false),
                    PriceDelta = table.Column<decimal>(type: "decimal(18,2)", precision: 18, scale: 2, nullable: false),
                    WorkingDaysDelta = table.Column<int>(type: "int", nullable: true),
                    ChangesJson = table.Column<string>(type: "nvarchar(max)", nullable: false),
                    TotalAtSend = table.Column<decimal>(type: "decimal(18,2)", precision: 18, scale: 2, nullable: true),
                    ProposedTotal = table.Column<decimal>(type: "decimal(18,2)", precision: 18, scale: 2, nullable: true),
                    CreatedBy = table.Column<string>(type: "nvarchar(450)", maxLength: 450, nullable: false),
                    CreatedAt = table.Column<DateTimeOffset>(type: "datetimeoffset", nullable: false),
                    UpdatedBy = table.Column<string>(type: "nvarchar(450)", maxLength: 450, nullable: false),
                    UpdatedAt = table.Column<DateTimeOffset>(type: "datetimeoffset", nullable: false),
                    SentBy = table.Column<string>(type: "nvarchar(450)", maxLength: 450, nullable: true),
                    SentAt = table.Column<DateTimeOffset>(type: "datetimeoffset", nullable: true),
                    ClosedBy = table.Column<string>(type: "nvarchar(450)", maxLength: 450, nullable: true),
                    ClosedAt = table.Column<DateTimeOffset>(type: "datetimeoffset", nullable: true),
                    ApprovalNumber = table.Column<int>(type: "int", nullable: true),
                    ReleasedPurchaseListsJson = table.Column<string>(type: "nvarchar(max)", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_ProposalSupplements", x => x.Id);
                    table.ForeignKey(
                        name: "FK_ProposalSupplements_WorkPlans_ProposalId",
                        column: x => x.ProposalId,
                        principalTable: "WorkPlans",
                        principalColumn: "ProposalId",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateIndex(
                name: "IX_WorkPurchaseLines_ProposalId_MaterialId",
                table: "WorkPurchaseLines",
                columns: new[] { "ProposalId", "MaterialId" });

            migrationBuilder.CreateIndex(
                name: "IX_WorkPurchaseLines_ProposalId_MaterialId_Status",
                table: "WorkPurchaseLines",
                columns: new[] { "ProposalId", "MaterialId", "Status" },
                unique: true,
                filter: "[Status] = 'Planned'");

            migrationBuilder.CreateIndex(
                name: "IX_ProposalSupplements_ProposalId_ApprovalNumber",
                table: "ProposalSupplements",
                columns: new[] { "ProposalId", "ApprovalNumber" },
                unique: true,
                filter: "[ApprovalNumber] IS NOT NULL");

            migrationBuilder.CreateIndex(
                name: "IX_ProposalSupplements_ProposalId_Status",
                table: "ProposalSupplements",
                columns: new[] { "ProposalId", "Status" },
                unique: true,
                filter: "[Status] IN ('Draft', 'Pending')");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "ProposalSupplements");

            migrationBuilder.DropPrimaryKey(
                name: "PK_WorkPurchaseLines",
                table: "WorkPurchaseLines");

            migrationBuilder.DropIndex(
                name: "IX_WorkPurchaseLines_ProposalId_MaterialId",
                table: "WorkPurchaseLines");

            migrationBuilder.DropIndex(
                name: "IX_WorkPurchaseLines_ProposalId_MaterialId_Status",
                table: "WorkPurchaseLines");

            migrationBuilder.DropColumn(
                name: "Id",
                table: "WorkPurchaseLines");

            migrationBuilder.AddPrimaryKey(
                name: "PK_WorkPurchaseLines",
                table: "WorkPurchaseLines",
                columns: new[] { "ProposalId", "MaterialId" });
        }
    }
}
