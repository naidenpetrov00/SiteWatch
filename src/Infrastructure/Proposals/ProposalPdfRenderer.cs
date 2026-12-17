using Application.Proposals;
using Domain.Entities;
using Microsoft.Extensions.Options;
using QuestPDF.Fluent;
using QuestPDF.Helpers;

namespace Infrastructure.Proposals;

internal sealed class ProposalPdfRenderer(IOptions<ProposalPdfOptions> options)
{
    public byte[] Render(
        Proposal proposal,
        ProposalBreakdownDto breakdown,
        DateTimeOffset issuedAt,
        string? issuerDisplayName)
    {
        var formatting = new ProposalPdfFormatting(proposal.CurrencyCode);

        return Document.Create(document =>
        {
            document.Page(page =>
            {
                page.Size(PageSizes.A4);
                page.MarginHorizontal(36);
                page.MarginTop(30);
                page.MarginBottom(14);
                page.DefaultTextStyle(style => style.FontFamily("Lato").FontSize(9.5f).FontColor("#242424"));

                page.Content().PaddingBottom(10).Column(column =>
                {
                    column.Spacing(6);
                    ProposalPdfHeader.Compose(column, proposal, options.Value.Company, issuedAt, issuerDisplayName);
                    ProposalPdfBreakdownTable.Compose(column, proposal, breakdown, formatting);
                    ProposalPdfSummary.Compose(column, proposal, breakdown.Total, formatting);
                });

                page.Footer().AlignCenter().Text(text =>
                {
                    text.DefaultTextStyle(style => style.FontSize(8).FontColor("#555555"));
                    text.CurrentPageNumber();
                    text.Span(" / ");
                    text.TotalPages();
                });
            });
        }).GeneratePdf();
    }
}
