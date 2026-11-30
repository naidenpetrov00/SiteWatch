using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Infrastructure.Data.Migrations
{
    /// <inheritdoc />
    public partial class AddSiteInsurance : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "InsuranceDocumentCleanups",
                columns: table => new
                {
                    BlobId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    NextAttemptAt = table.Column<DateTimeOffset>(type: "datetimeoffset", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_InsuranceDocumentCleanups", x => x.BlobId);
                });

            migrationBuilder.CreateTable(
                name: "SiteInsurancePolicies",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    SiteId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    Insurer = table.Column<string>(type: "nvarchar(200)", maxLength: 200, nullable: false),
                    PolicyNumber = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: false),
                    Coverage = table.Column<string>(type: "nvarchar(16)", maxLength: 16, nullable: false),
                    CoverageDescription = table.Column<string>(type: "nvarchar(2000)", maxLength: 2000, nullable: true),
                    StartDate = table.Column<DateOnly>(type: "date", nullable: false),
                    EndDate = table.Column<DateOnly>(type: "date", nullable: false),
                    ClaimsPhone = table.Column<string>(type: "nvarchar(64)", maxLength: 64, nullable: true),
                    DocumentBlobId = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    DocumentFileName = table.Column<string>(type: "nvarchar(255)", maxLength: 255, nullable: true),
                    VoidedAt = table.Column<DateTimeOffset>(type: "datetimeoffset", nullable: true),
                    VoidedByUserId = table.Column<string>(type: "nvarchar(450)", maxLength: 450, nullable: true),
                    RowVersion = table.Column<byte[]>(type: "rowversion", rowVersion: true, nullable: false),
                    Created = table.Column<DateTimeOffset>(type: "datetimeoffset", nullable: false),
                    CreatedBy = table.Column<string>(type: "nvarchar(450)", maxLength: 450, nullable: true),
                    LastModified = table.Column<DateTimeOffset>(type: "datetimeoffset", nullable: false),
                    LastModifiedBy = table.Column<string>(type: "nvarchar(450)", maxLength: 450, nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_SiteInsurancePolicies", x => x.Id);
                    table.UniqueConstraint("AK_SiteInsurancePolicies_SiteId_Id", x => new { x.SiteId, x.Id });
                    table.CheckConstraint("CK_SiteInsurancePolicies_Document", "([DocumentBlobId] IS NULL AND [DocumentFileName] IS NULL) OR ([DocumentBlobId] IS NOT NULL AND [DocumentFileName] IS NOT NULL)");
                    table.CheckConstraint("CK_SiteInsurancePolicies_Period", "[StartDate] <= [EndDate]");
                    table.CheckConstraint("CK_SiteInsurancePolicies_VoidAudit", "([VoidedAt] IS NULL AND [VoidedByUserId] IS NULL) OR ([VoidedAt] IS NOT NULL AND [VoidedByUserId] IS NOT NULL)");
                    table.ForeignKey(
                        name: "FK_SiteInsurancePolicies_Sites_SiteId",
                        column: x => x.SiteId,
                        principalTable: "Sites",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "SiteInsuranceRequests",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    SiteId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    SiteAddress = table.Column<string>(type: "nvarchar(200)", maxLength: 200, nullable: false),
                    SubmittedByUserId = table.Column<string>(type: "nvarchar(450)", maxLength: 450, nullable: false),
                    Coverage = table.Column<string>(type: "nvarchar(16)", maxLength: 16, nullable: false),
                    ContactPhone = table.Column<string>(type: "nvarchar(64)", maxLength: 64, nullable: false),
                    Note = table.Column<string>(type: "nvarchar(2000)", maxLength: 2000, nullable: true),
                    RenewalOfPolicyId = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    ResultPolicyId = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    Status = table.Column<string>(type: "nvarchar(32)", maxLength: 32, nullable: false),
                    TakenAt = table.Column<DateTimeOffset>(type: "datetimeoffset", nullable: true),
                    TakenByUserId = table.Column<string>(type: "nvarchar(450)", maxLength: 450, nullable: true),
                    ClosedAt = table.Column<DateTimeOffset>(type: "datetimeoffset", nullable: true),
                    ClosedByUserId = table.Column<string>(type: "nvarchar(450)", maxLength: 450, nullable: true),
                    RowVersion = table.Column<byte[]>(type: "rowversion", rowVersion: true, nullable: false),
                    Created = table.Column<DateTimeOffset>(type: "datetimeoffset", nullable: false),
                    CreatedBy = table.Column<string>(type: "nvarchar(450)", maxLength: 450, nullable: true),
                    LastModified = table.Column<DateTimeOffset>(type: "datetimeoffset", nullable: false),
                    LastModifiedBy = table.Column<string>(type: "nvarchar(450)", maxLength: 450, nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_SiteInsuranceRequests", x => x.Id);
                    table.CheckConstraint("CK_SiteInsuranceRequests_Renewal", "[RenewalOfPolicyId] IS NULL OR [ResultPolicyId] IS NULL OR [RenewalOfPolicyId] <> [ResultPolicyId]");
                    table.CheckConstraint("CK_SiteInsuranceRequests_Result", "([Status] = N'PolicyIssued' AND [ResultPolicyId] IS NOT NULL) OR ([Status] <> N'PolicyIssued' AND [ResultPolicyId] IS NULL)");
                    table.ForeignKey(
                        name: "FK_SiteInsuranceRequests_SiteInsurancePolicies_SiteId_RenewalOfPolicyId",
                        columns: x => new { x.SiteId, x.RenewalOfPolicyId },
                        principalTable: "SiteInsurancePolicies",
                        principalColumns: new[] { "SiteId", "Id" },
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_SiteInsuranceRequests_SiteInsurancePolicies_SiteId_ResultPolicyId",
                        columns: x => new { x.SiteId, x.ResultPolicyId },
                        principalTable: "SiteInsurancePolicies",
                        principalColumns: new[] { "SiteId", "Id" },
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_SiteInsuranceRequests_Sites_SiteId",
                        column: x => x.SiteId,
                        principalTable: "Sites",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateIndex(
                name: "IX_InsuranceDocumentCleanups_NextAttemptAt_BlobId",
                table: "InsuranceDocumentCleanups",
                columns: new[] { "NextAttemptAt", "BlobId" });

            migrationBuilder.CreateIndex(
                name: "IX_SiteInsurancePolicies_DocumentBlobId",
                table: "SiteInsurancePolicies",
                column: "DocumentBlobId",
                unique: true,
                filter: "[DocumentBlobId] IS NOT NULL");

            migrationBuilder.CreateIndex(
                name: "IX_SiteInsurancePolicies_EndDate_Id",
                table: "SiteInsurancePolicies",
                columns: new[] { "EndDate", "Id" },
                filter: "[VoidedAt] IS NULL");

            migrationBuilder.CreateIndex(
                name: "IX_SiteInsurancePolicies_SiteId_StartDate",
                table: "SiteInsurancePolicies",
                columns: new[] { "SiteId", "StartDate" });

            migrationBuilder.CreateIndex(
                name: "IX_SiteInsuranceRequests_SiteId_RenewalOfPolicyId",
                table: "SiteInsuranceRequests",
                columns: new[] { "SiteId", "RenewalOfPolicyId" });

            migrationBuilder.CreateIndex(
                name: "IX_SiteInsuranceRequests_SiteId_ResultPolicyId",
                table: "SiteInsuranceRequests",
                columns: new[] { "SiteId", "ResultPolicyId" });

            migrationBuilder.CreateIndex(
                name: "IX_SiteInsuranceRequests_SiteId_Status_Created",
                table: "SiteInsuranceRequests",
                columns: new[] { "SiteId", "Status", "Created" });

            migrationBuilder.CreateIndex(
                name: "IX_SiteInsuranceRequests_SiteId_SubmittedByUserId_Created",
                table: "SiteInsuranceRequests",
                columns: new[] { "SiteId", "SubmittedByUserId", "Created" });

            migrationBuilder.CreateIndex(
                name: "UX_SiteInsuranceRequests_ResultPolicyId",
                table: "SiteInsuranceRequests",
                column: "ResultPolicyId",
                unique: true,
                filter: "[ResultPolicyId] IS NOT NULL");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "InsuranceDocumentCleanups");

            migrationBuilder.DropTable(
                name: "SiteInsuranceRequests");

            migrationBuilder.DropTable(
                name: "SiteInsurancePolicies");
        }
    }
}
