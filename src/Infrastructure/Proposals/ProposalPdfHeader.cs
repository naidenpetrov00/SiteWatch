using Application.Proposals;
using Domain.Entities;
using QuestPDF.Fluent;

namespace Infrastructure.Proposals;

internal static class ProposalPdfHeader
{
    public static void Compose(
        ColumnDescriptor column,
        Proposal proposal,
        ProposalPdfCompanyOptions company,
        DateTimeOffset issuedAt,
        string? issuerDisplayName)
    {
        column.Item().Row(row =>
        {
            row.Spacing(12);
            row.RelativeItem(4).Column(recipient =>
            {
                recipient.Spacing(3);
                recipient.Item().Text("НА ВНИМАНИЕТО НА").FontSize(8);
                recipient.Item().Text(proposal.RecipientDisplayName).FontSize(12).Bold();
                recipient.Item().Text($"Имейл: {proposal.RecipientEmail}");
            });
            row.RelativeItem(6).Background("#F2F2F2").Border(0.5f).BorderColor("#999999")
                .Padding(8).Column(details =>
                {
                    details.Spacing(3);
                    details.Item().Text("ДАННИ НА ФИРМАТА · ИЗПЪЛНИТЕЛ").FontSize(8).SemiBold();
                    details.Item().Text(company.Name).FontSize(12).Bold();
                    details.Item().Text(text =>
                    {
                        text.Span("ЕИК: ").SemiBold();
                        text.Span(company.RegistrationNumber);
                        text.Span("    МОЛ: ").SemiBold();
                        text.Span(company.Representative);
                    });
                    details.Item().Text(text =>
                    {
                        text.Span("Адрес: ").SemiBold();
                        text.Span(company.Address);
                    });
                });
        });

        column.Item().BorderTop(0.5f).BorderColor("#555555").PaddingTop(8)
            .Text("Ценово предложение за ремонтни дейности").FontSize(20);
        column.Item().Column(site =>
        {
            site.Spacing(3);
            site.Item().Text($"Обект: {proposal.SiteName}").SemiBold();
            site.Item().Text($"Адрес на обекта: {proposal.SiteAddress}");
        });

        var date = ProposalActions.Today(issuedAt).ToString("dd.MM.yyyy 'г.'", ProposalPdfFormatting.Culture);
        var validUntil = proposal.ValidUntil?.ToString("dd.MM.yyyy 'г.'", ProposalPdfFormatting.Culture);
        column.Item().BorderBottom(0.5f).BorderColor("#999999").PaddingBottom(6).Text(text =>
        {
            text.Span($"№ {proposal.NumberId}   Ревизия {proposal.RevisionNumber}").SemiBold();
            text.Span($"   Дата: {date}   Валидна до: {validUntil}");
            if (issuerDisplayName is not null)
            {
                text.Span($"   Изготвил: {issuerDisplayName}");
            }
        });
    }
}
