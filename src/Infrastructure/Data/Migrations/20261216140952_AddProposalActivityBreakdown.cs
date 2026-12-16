using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Infrastructure.Data.Migrations
{
    /// <inheritdoc />
    public partial class AddProposalActivityBreakdown : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<bool>(
                name: "HasSavedBreakdown",
                table: "Proposals",
                type: "bit",
                nullable: false,
                defaultValue: false);

            migrationBuilder.AddColumn<string>(
                name: "SelectedProductUrl",
                table: "ProposalProductLines",
                type: "nvarchar(2048)",
                maxLength: 2048,
                nullable: true);

            migrationBuilder.AddColumn<Guid>(
                name: "SourceOfferActivitySectionId",
                table: "ProposalProductLines",
                type: "uniqueidentifier",
                nullable: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "HasSavedBreakdown",
                table: "Proposals");

            migrationBuilder.DropColumn(
                name: "SelectedProductUrl",
                table: "ProposalProductLines");

            migrationBuilder.DropColumn(
                name: "SourceOfferActivitySectionId",
                table: "ProposalProductLines");
        }
    }
}
