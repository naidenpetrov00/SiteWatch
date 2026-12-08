using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Infrastructure.Data.Migrations
{
    /// <inheritdoc />
    public partial class AddWorkPlansAndPurchasing : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "WorkPlans",
                columns: table => new
                {
                    ProposalId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    AssigneeId = table.Column<string>(type: "nvarchar(450)", maxLength: 450, nullable: true),
                    StartedAt = table.Column<DateTimeOffset>(type: "datetimeoffset", nullable: true),
                    StartedBy = table.Column<string>(type: "nvarchar(450)", maxLength: 450, nullable: true),
                    Version = table.Column<Guid>(type: "uniqueidentifier", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_WorkPlans", x => x.ProposalId);
                    table.ForeignKey(
                        name: "FK_WorkPlans_Proposals_ProposalId",
                        column: x => x.ProposalId,
                        principalTable: "Proposals",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "WorkPlanProgress",
                columns: table => new
                {
                    ProposalId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    ActivityRowId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    Percent = table.Column<int>(type: "int", nullable: false),
                    Note = table.Column<string>(type: "nvarchar(1000)", maxLength: 1000, nullable: true),
                    UpdatedAt = table.Column<DateTimeOffset>(type: "datetimeoffset", nullable: false),
                    UpdatedBy = table.Column<string>(type: "nvarchar(450)", maxLength: 450, nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_WorkPlanProgress", x => new { x.ProposalId, x.ActivityRowId });
                    table.ForeignKey(
                        name: "FK_WorkPlanProgress_WorkPlans_ProposalId",
                        column: x => x.ProposalId,
                        principalTable: "WorkPlans",
                        principalColumn: "ProposalId",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateTable(
                name: "WorkPurchaseLists",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    ProposalId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    RetailerId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    RetailerName = table.Column<string>(type: "nvarchar(200)", maxLength: 200, nullable: false),
                    DeliveryCost = table.Column<decimal>(type: "decimal(18,2)", precision: 18, scale: 2, nullable: true),
                    CreatedAt = table.Column<DateTimeOffset>(type: "datetimeoffset", nullable: false),
                    HasPlacedOrder = table.Column<bool>(type: "bit", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_WorkPurchaseLists", x => x.Id);
                    table.UniqueConstraint("AK_WorkPurchaseLists_ProposalId_Id", x => new { x.ProposalId, x.Id });
                    table.ForeignKey(
                        name: "FK_WorkPurchaseLists_WorkPlans_ProposalId",
                        column: x => x.ProposalId,
                        principalTable: "WorkPlans",
                        principalColumn: "ProposalId",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateTable(
                name: "WorkPurchaseLines",
                columns: table => new
                {
                    ProposalId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    MaterialId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    ListId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    Unit = table.Column<string>(type: "nvarchar(80)", maxLength: 80, nullable: false),
                    PackageSize = table.Column<decimal>(type: "decimal(28,8)", precision: 28, scale: 8, nullable: true),
                    PackageUnit = table.Column<string>(type: "nvarchar(80)", maxLength: 80, nullable: true),
                    WholeUnits = table.Column<bool>(type: "bit", nullable: false),
                    Quantity = table.Column<decimal>(type: "decimal(28,8)", precision: 28, scale: 8, nullable: false),
                    UnitPrice = table.Column<decimal>(type: "decimal(18,2)", precision: 18, scale: 2, nullable: false),
                    MaterialCost = table.Column<decimal>(type: "decimal(18,2)", precision: 18, scale: 2, nullable: false),
                    VerifiedQuantity = table.Column<decimal>(type: "decimal(28,8)", precision: 28, scale: 8, nullable: false),
                    VerifiedAt = table.Column<DateTimeOffset>(type: "datetimeoffset", nullable: false),
                    VerifiedBy = table.Column<string>(type: "nvarchar(450)", maxLength: 450, nullable: false),
                    ObservationId = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    Status = table.Column<string>(type: "nvarchar(16)", maxLength: 16, nullable: false),
                    OrderedAt = table.Column<DateTimeOffset>(type: "datetimeoffset", nullable: true),
                    DeliveredAt = table.Column<DateTimeOffset>(type: "datetimeoffset", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_WorkPurchaseLines", x => new { x.ProposalId, x.MaterialId });
                    table.ForeignKey(
                        name: "FK_WorkPurchaseLines_WorkPurchaseLists_ProposalId_ListId",
                        columns: x => new { x.ProposalId, x.ListId },
                        principalTable: "WorkPurchaseLists",
                        principalColumns: new[] { "ProposalId", "Id" },
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateIndex(
                name: "IX_WorkPlans_AssigneeId",
                table: "WorkPlans",
                column: "AssigneeId");

            migrationBuilder.CreateIndex(
                name: "IX_WorkPurchaseLines_ProposalId_ListId",
                table: "WorkPurchaseLines",
                columns: new[] { "ProposalId", "ListId" });

            migrationBuilder.CreateIndex(
                name: "IX_WorkPurchaseLists_ProposalId_RetailerId",
                table: "WorkPurchaseLists",
                columns: new[] { "ProposalId", "RetailerId" },
                unique: true,
                filter: "[HasPlacedOrder] = 0");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "WorkPlanProgress");

            migrationBuilder.DropTable(
                name: "WorkPurchaseLines");

            migrationBuilder.DropTable(
                name: "WorkPurchaseLists");

            migrationBuilder.DropTable(
                name: "WorkPlans");
        }
    }
}
