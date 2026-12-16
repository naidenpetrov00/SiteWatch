using Application.Proposals;
using Domain.Entities;
using Domain.SeedWork.Enums;
using Microsoft.EntityFrameworkCore;

namespace Infrastructure.Proposals;

internal sealed partial class ProposalService
{
    private async Task<ProposalBreakdownDto?> LoadBreakdownAsync(Proposal proposal, CancellationToken token)
    {
        if (!proposal.IsClientVisible())
        {
            return null;
        }

        var historicalReferences = proposal.HasSavedBreakdown
            ? null
            : await LoadHistoricalBreakdownReferencesAsync(proposal, token);
        return ProposalBreakdownDto.From(proposal, historicalReferences);
    }

    private async Task<IReadOnlyDictionary<Guid, (Guid? SourceOfferActivitySectionId, string? SelectedProductUrl)>>
        LoadHistoricalBreakdownReferencesAsync(Proposal proposal, CancellationToken token)
    {
        var references = new Dictionary<Guid, (Guid? SourceOfferActivitySectionId, string? SelectedProductUrl)>();
        if (proposal.SourceOfferFinalizedAt is not { } finalizedAt || proposal.ProductLines.Count == 0)
        {
            return references;
        }

        var sourceProductLineIds = proposal.ProductLines.Select(line => line.SourceOfferProductLineId).Distinct().ToArray();
        var sourceLines = await dbContext.OfferProductLines.AsNoTracking()
            .Where(line => line.OfferId == proposal.SourceOfferId
                && line.Offer.SiteId == proposal.SiteId
                && line.Offer.FinalizedAt == finalizedAt
                && (line.Offer.Status == OfferStatus.Finalized || line.Offer.Status == OfferStatus.Archived)
                && sourceProductLineIds.Contains(line.Id))
            .Include(line => line.OfferProductRequirement)
            .Include(line => line.PriceSelection)
            .ToDictionaryAsync(line => line.Id, token);

        var sourceSectionIds = proposal.Activities.SelectMany(activity => activity.Sections)
            .Select(section => section.SourceOfferActivitySectionId)
            .ToHashSet();
        foreach (var line in proposal.ProductLines)
        {
            if (!sourceLines.TryGetValue(line.SourceOfferProductLineId, out var sourceLine)
                || sourceLine.ProductId != line.ProductId)
            {
                continue;
            }

            var sourceSectionId = sourceLine.OfferProductRequirement?.OfferActivitySectionId;
            var sectionId = sourceSectionId is Guid id && sourceSectionIds.Contains(id) ? sourceSectionId : null;
            var selection = sourceLine.PriceSelection;
            var productUrl = selection is not null
                && selection.RetailerId == line.SelectedRetailerId
                && selection.Amount == line.SelectedPriceAmount
                && selection.CurrencyCode == line.SelectedPriceCurrencyCode
                && selection.Basis == line.SelectedPriceBasis
                ? selection.ProductUrl
                : null;
            references.Add(line.Id, (sectionId, productUrl));
        }

        return references;
    }
}
