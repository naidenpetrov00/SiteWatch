using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Infrastructure.Data.Migrations
{
    /// <inheritdoc />
    public partial class AddProposalRevisionWorkflow : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_Proposals_NumberId_RevisionNumber",
                table: "Proposals");

            migrationBuilder.DropIndex(
                name: "IX_Proposals_SourceOfferId",
                table: "Proposals");

            migrationBuilder.DropIndex(
                name: "IX_Proposals_SourceOfferId_RevisionNumber",
                table: "Proposals");

            migrationBuilder.DropCheckConstraint(
                name: "CK_Proposals_ResponseMetadata",
                table: "Proposals");

            migrationBuilder.AlterColumn<DateTimeOffset>(
                name: "SourceOfferFinalizedAt",
                table: "Proposals",
                type: "datetimeoffset",
                nullable: true,
                oldClrType: typeof(DateTimeOffset),
                oldType: "datetimeoffset");

            migrationBuilder.AddColumn<Guid>(
                name: "ChangeRequestId",
                table: "Proposals",
                type: "uniqueidentifier",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "ChangeSummary",
                table: "Proposals",
                type: "nvarchar(500)",
                maxLength: 500,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "DiscardReason",
                table: "Proposals",
                type: "nvarchar(40)",
                maxLength: 40,
                nullable: true);

            migrationBuilder.AddColumn<Guid>(
                name: "PreviousProposalId",
                table: "Proposals",
                type: "uniqueidentifier",
                nullable: true);

            migrationBuilder.AddColumn<Guid>(
                name: "RevisionProposalId",
                table: "Offers",
                type: "uniqueidentifier",
                nullable: true);

            migrationBuilder.AddColumn<int>(
                name: "ProposalSortOrder",
                table: "OfferProductLines",
                type: "int",
                nullable: true);

            migrationBuilder.CreateTable(
                name: "ProposalChangeRequests",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    ProposalId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    AuthorUserId = table.Column<string>(type: "nvarchar(450)", maxLength: 450, nullable: false),
                    AuthorDisplayName = table.Column<string>(type: "nvarchar(450)", maxLength: 450, nullable: false),
                    RequestedAt = table.Column<DateTimeOffset>(type: "datetimeoffset", nullable: false),
                    Comment = table.Column<string>(type: "nvarchar(2000)", maxLength: 2000, nullable: false),
                    Status = table.Column<string>(type: "nvarchar(32)", maxLength: 32, nullable: false),
                    ClosedAt = table.Column<DateTimeOffset>(type: "datetimeoffset", nullable: true),
                    ClosedByUserId = table.Column<string>(type: "nvarchar(450)", maxLength: 450, nullable: true),
                    Clarification = table.Column<string>(type: "nvarchar(2000)", maxLength: 2000, nullable: true),
                    IssuedRevisionId = table.Column<Guid>(type: "uniqueidentifier", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_ProposalChangeRequests", x => x.Id);
                    table.ForeignKey(
                        name: "FK_ProposalChangeRequests_Proposals_IssuedRevisionId",
                        column: x => x.IssuedRevisionId,
                        principalTable: "Proposals",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_ProposalChangeRequests_Proposals_ProposalId",
                        column: x => x.ProposalId,
                        principalTable: "Proposals",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateIndex(
                name: "IX_Proposals_ChangeRequestId",
                table: "Proposals",
                column: "ChangeRequestId");

            migrationBuilder.CreateIndex(
                name: "IX_Proposals_InitialOffer",
                table: "Proposals",
                column: "SourceOfferId",
                unique: true,
                filter: "[RevisionNumber] = 1");

            migrationBuilder.CreateIndex(
                name: "IX_Proposals_NumberId",
                table: "Proposals",
                column: "NumberId",
                unique: true,
                filter: "[Status] = N'Draft'");

            migrationBuilder.CreateIndex(
                name: "IX_Proposals_NumberId_RevisionNumber",
                table: "Proposals",
                columns: new[] { "NumberId", "RevisionNumber" },
                unique: true,
                filter: "[Status] <> N'Discarded'");

            migrationBuilder.CreateIndex(
                name: "IX_Proposals_PreviousProposalId",
                table: "Proposals",
                column: "PreviousProposalId");

            migrationBuilder.CreateIndex(
                name: "IX_Proposals_SourceOfferId",
                table: "Proposals",
                column: "SourceOfferId");

            migrationBuilder.AddCheckConstraint(
                name: "CK_Proposals_ResponseMetadata",
                table: "Proposals",
                sql: "(([Status] IN (N'Draft', N'Issued', N'Discarded') AND [RespondedAt] IS NULL AND [RespondedByUserId] IS NULL AND [ResponseComment] IS NULL) OR ([Status] IN (N'Accepted', N'Rejected') AND [RespondedAt] IS NOT NULL AND [RespondedByUserId] IS NOT NULL))");

            migrationBuilder.CreateIndex(
                name: "IX_Offers_RevisionProposalId",
                table: "Offers",
                column: "RevisionProposalId",
                unique: true,
                filter: "[RevisionProposalId] IS NOT NULL");

            migrationBuilder.CreateIndex(
                name: "IX_ProposalChangeRequests_IssuedRevisionId",
                table: "ProposalChangeRequests",
                column: "IssuedRevisionId");

            migrationBuilder.CreateIndex(
                name: "IX_ProposalChangeRequests_Open",
                table: "ProposalChangeRequests",
                column: "ProposalId",
                unique: true,
                filter: "[Status] = N'Open'");

            migrationBuilder.CreateIndex(
                name: "IX_ProposalChangeRequests_ProposalId_RequestedAt",
                table: "ProposalChangeRequests",
                columns: new[] { "ProposalId", "RequestedAt" });

            migrationBuilder.AddForeignKey(
                name: "FK_Proposals_ProposalChangeRequests_ChangeRequestId",
                table: "Proposals",
                column: "ChangeRequestId",
                principalTable: "ProposalChangeRequests",
                principalColumn: "Id",
                onDelete: ReferentialAction.Restrict);

            migrationBuilder.AddForeignKey(
                name: "FK_Proposals_Proposals_PreviousProposalId",
                table: "Proposals",
                column: "PreviousProposalId",
                principalTable: "Proposals",
                principalColumn: "Id",
                onDelete: ReferentialAction.Restrict);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropForeignKey(
                name: "FK_Proposals_ProposalChangeRequests_ChangeRequestId",
                table: "Proposals");

            migrationBuilder.DropForeignKey(
                name: "FK_Proposals_Proposals_PreviousProposalId",
                table: "Proposals");

            migrationBuilder.DropTable(
                name: "ProposalChangeRequests");

            migrationBuilder.DropIndex(
                name: "IX_Proposals_ChangeRequestId",
                table: "Proposals");

            migrationBuilder.DropIndex(
                name: "IX_Proposals_InitialOffer",
                table: "Proposals");

            migrationBuilder.DropIndex(
                name: "IX_Proposals_NumberId",
                table: "Proposals");

            migrationBuilder.DropIndex(
                name: "IX_Proposals_NumberId_RevisionNumber",
                table: "Proposals");

            migrationBuilder.DropIndex(
                name: "IX_Proposals_PreviousProposalId",
                table: "Proposals");

            migrationBuilder.DropIndex(
                name: "IX_Proposals_SourceOfferId",
                table: "Proposals");

            migrationBuilder.DropCheckConstraint(
                name: "CK_Proposals_ResponseMetadata",
                table: "Proposals");

            migrationBuilder.DropIndex(
                name: "IX_Offers_RevisionProposalId",
                table: "Offers");

            migrationBuilder.DropColumn(
                name: "ChangeRequestId",
                table: "Proposals");

            migrationBuilder.DropColumn(
                name: "ChangeSummary",
                table: "Proposals");

            migrationBuilder.DropColumn(
                name: "DiscardReason",
                table: "Proposals");

            migrationBuilder.DropColumn(
                name: "PreviousProposalId",
                table: "Proposals");

            migrationBuilder.DropColumn(
                name: "RevisionProposalId",
                table: "Offers");

            migrationBuilder.DropColumn(
                name: "ProposalSortOrder",
                table: "OfferProductLines");

            migrationBuilder.AlterColumn<DateTimeOffset>(
                name: "SourceOfferFinalizedAt",
                table: "Proposals",
                type: "datetimeoffset",
                nullable: false,
                defaultValue: new DateTimeOffset(new DateTime(1, 1, 1, 0, 0, 0, 0, DateTimeKind.Unspecified), new TimeSpan(0, 0, 0, 0, 0)),
                oldClrType: typeof(DateTimeOffset),
                oldType: "datetimeoffset",
                oldNullable: true);

            migrationBuilder.CreateIndex(
                name: "IX_Proposals_NumberId_RevisionNumber",
                table: "Proposals",
                columns: new[] { "NumberId", "RevisionNumber" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_Proposals_SourceOfferId",
                table: "Proposals",
                column: "SourceOfferId",
                unique: true,
                filter: "[Status] = N'Draft'");

            migrationBuilder.CreateIndex(
                name: "IX_Proposals_SourceOfferId_RevisionNumber",
                table: "Proposals",
                columns: new[] { "SourceOfferId", "RevisionNumber" },
                unique: true);

            migrationBuilder.AddCheckConstraint(
                name: "CK_Proposals_ResponseMetadata",
                table: "Proposals",
                sql: "(([Status] IN (N'Draft', N'Issued') AND [RespondedAt] IS NULL AND [RespondedByUserId] IS NULL AND [ResponseComment] IS NULL) OR ([Status] IN (N'Accepted', N'Rejected') AND [RespondedAt] IS NOT NULL AND [RespondedByUserId] IS NOT NULL))");
        }
    }
}
