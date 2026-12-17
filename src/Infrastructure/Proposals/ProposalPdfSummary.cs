using Domain.Entities;
using QuestPDF.Fluent;
using QuestPDF.Infrastructure;
using static Infrastructure.Proposals.ProposalPdfFormatting;

namespace Infrastructure.Proposals;

internal static class ProposalPdfSummary
{
    public static void Compose(
        ColumnDescriptor column,
        Proposal proposal,
        string total,
        ProposalPdfFormatting formatting)
    {
        column.Item().PreventPageBreak().Column(summary =>
        {
            summary.Spacing(3);
            summary.Item().Row(row =>
            {
                row.RelativeItem(1);
                row.RelativeItem(2).Column(totals =>
                {
                    AmountRow(totals, "Труд преди отстъпки", formatting.Money(proposal.ActivitySubtotalBeforeDiscount));
                    AmountRow(totals, "Материали преди отстъпки", formatting.Money(proposal.ProductSubtotalBeforeDiscount));
                    DiscountRow(totals, "Отстъпка за труд", proposal.ActivityDiscountPercentage,
                        proposal.ActivityDiscountAmount, formatting);
                    DiscountRow(totals, "Отстъпка за материали", proposal.ProductDiscountPercentage,
                        proposal.ProductDiscountAmount, formatting);
                });
            });
            summary.Item().Background(DarkBackground).Padding(7).Row(row =>
            {
                row.RelativeItem().AlignMiddle().Text("КРАЙНА СТОЙНОСТ").Bold().FontColor("#FFFFFF");
                row.RelativeItem().AlignMiddle().AlignRight().Text(formatting.Money(total))
                    .FontSize(13).Bold().FontColor("#FFFFFF");
            });
        });

        if (proposal.PublicNotes is not null || proposal.PaymentTerms is not null)
        {
            column.Item().EnsureSpace(32).Row(row =>
            {
                row.Spacing(14);
                if (proposal.PublicNotes is { } notes)
                {
                    TextBlock(row.RelativeItem(), "ЗАБЕЛЕЖКИ", notes);
                }

                if (proposal.PaymentTerms is { } paymentTerms)
                {
                    TextBlock(row.RelativeItem(), "ПЛАН ЗА ПЛАЩАНЕ", paymentTerms);
                }
            });
        }

        if (proposal.ChangeSummary is { } changeSummary)
        {
            TextBlock(column.Item().EnsureSpace(32), "ПРОМЕНИ В РЕВИЗИЯТА", changeSummary);
        }
    }

    private static void DiscountRow(
        ColumnDescriptor column,
        string label,
        decimal percentage,
        decimal amount,
        ProposalPdfFormatting formatting)
    {
        if (percentage > 0m || amount != 0m)
        {
            var title = percentage > 0m ? $"{label} ({percentage.ToString("0.##", Culture)}%)" : label;
            AmountRow(column, title, formatting.Money(-amount));
        }
    }

    private static void AmountRow(ColumnDescriptor column, string title, string amount) =>
        column.Item().BorderBottom(0.5f).BorderColor("#D3D3D3").PaddingVertical(2).Row(row =>
        {
            row.RelativeItem(2).Text(title);
            row.RelativeItem().AlignRight().Text(amount);
        });

    private static void TextBlock(IContainer container, string title, string content) =>
        container.Column(block =>
        {
            block.Spacing(3);
            block.Item().Text(title).FontSize(10).Bold();
            block.Item().Text(content);
        });
}
