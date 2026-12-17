using System.Globalization;
using Domain.Entities;
using Domain.SeedWork.Enums;
using static Application.Offers.Pricing.ExactCommercialTotalsDto;

namespace Application.Proposals;

/// <summary>Groups the issued positions and includes the exact final total after discounts.</summary>
public sealed record ProposalBreakdownDto(
    string Total,
    IReadOnlyList<ProposalBreakdownActivityDto> Activities,
    IReadOnlyList<ProposalBreakdownMaterialDto> StandaloneMaterials)
{
    public static ProposalBreakdownDto From(
        Proposal proposal,
        IReadOnlyDictionary<Guid, (Guid? SourceOfferActivitySectionId, string? SelectedProductUrl)>? historicalReferences) =>
        proposal.HasSavedBreakdown
            ? FromSnapshot(proposal)
            : Build(proposal, line => historicalReferences?.GetValueOrDefault(line.Id) ?? default);

    public static ProposalBreakdownDto FromSnapshot(Proposal proposal) =>
        Build(proposal, line => (line.SourceOfferActivitySectionId, line.SelectedProductUrl));

    private static ProposalBreakdownDto Build(
        Proposal proposal,
        Func<ProposalProductLine, (Guid? SourceOfferActivitySectionId, string? SelectedProductUrl)> getReference)
    {
        var sourceSectionIds = proposal.Activities.SelectMany(activity => activity.Sections)
            .GroupBy(section => section.SourceOfferActivitySectionId)
            .Where(group => group.Count() == 1)
            .Select(group => group.Key)
            .ToHashSet();
        var productsBySection = proposal.ProductLines.OrderBy(line => line.SortOrder).ThenBy(line => line.Id)
            .Select(line =>
            {
                var (sourceSectionId, productUrl) = getReference(line);
                var sectionId = sourceSectionId is Guid id && sourceSectionIds.Contains(id) ? sourceSectionId : null;
                decimal? total = line.RequiredTotal.HasValue || line.OptionalTotal.HasValue
                    ? (line.RequiredTotal ?? 0m) + (line.OptionalTotal ?? 0m)
                    : null;
                var material = new ProposalBreakdownMaterialDto(
                    line.Id, line.Title, FormatQuantity(line.RequiredQuantity + line.OptionalQuantity), null,
                    line.PackageQuantity?.ToString("0.####", CultureInfo.InvariantCulture), line.PackageUnit?.ToCode(),
                    FormatAmount(line.SelectedPriceAmount), line.SelectedPriceBasis?.ToCode(), FormatAmount(total),
                    line.SelectedRetailerDisplayName, productUrl, line.IsOptionalPriceExcluded);
                return new { SectionId = sectionId, Total = total, Material = material };
            })
            .ToLookup(product => product.SectionId);

        var activities = new List<ProposalBreakdownActivityDto>();
        foreach (var activity in proposal.Activities.OrderBy(activity => activity.SortOrder).ThenBy(activity => activity.Id))
        {
            var sections = new List<ProposalBreakdownSectionDto>();
            var activityTotal = 0m;
            foreach (var section in activity.Sections.OrderBy(section => section.SortOrder).ThenBy(section => section.Id))
            {
                var products = productsBySection[section.SourceOfferActivitySectionId];
                activityTotal += section.CalculatedTotal + products.Sum(product => product.Total ?? 0m);
                sections.Add(new ProposalBreakdownSectionDto(
                    section.Id, section.Name ?? "Measurement",
                    FormatQuantity(section.RequestedMeasurement), section.MeasurementUnit.ToCode(),
                    FormatAmount(section.CalculatedTotal)!,
                    products.Select(product => product.Material).ToList()));
            }

            activities.Add(new ProposalBreakdownActivityDto(
                activity.Id, activity.Name, activity.Description, FormatAmount(activityTotal)!, sections));
        }

        var standaloneMaterials = productsBySection[null].Select(product => product.Material).ToList();
        foreach (var item in proposal.ManualItems.OrderBy(item => item.SortOrder).ThenBy(item => item.Id))
        {
            if (item.Kind == OfferManualItemKind.Activity)
            {
                activities.Add(new ProposalBreakdownActivityDto(item.Id, item.Name, null, FormatAmount(item.LineTotal)!, []));
            }
            else if (item.Kind == OfferManualItemKind.Product)
            {
                standaloneMaterials.Add(new ProposalBreakdownMaterialDto(
                    item.Id, item.Name, FormatQuantity(item.Quantity), item.Unit, null, null,
                    FormatAmount(item.UnitPrice), "unit", FormatAmount(item.LineTotal), null, null, false));
            }
        }

        return new ProposalBreakdownDto(FormatAmount(proposal.Total)!, activities, standaloneMaterials);
    }

    private static string FormatQuantity(decimal quantity) =>
        quantity.ToString("0.########", CultureInfo.InvariantCulture);
}

/// <summary>Represents an activity with its labor and included material total before discounts.</summary>
public sealed record ProposalBreakdownActivityDto(
    Guid Id, string Name, string? Description, string Total, IReadOnlyList<ProposalBreakdownSectionDto> Sections);

/// <summary>Represents a priced activity section and the products assigned to it.</summary>
public sealed record ProposalBreakdownSectionDto(
    Guid Id,
    string Name,
    string RequestedMeasurement,
    string MeasurementUnit,
    string LaborTotal,
    IReadOnlyList<ProposalBreakdownMaterialDto> Products);

/// <summary>Represents a snapshot material and its saved quantity, pricing, and retailer information.</summary>
public sealed record ProposalBreakdownMaterialDto(
    Guid Id,
    string Name,
    string Quantity,
    string? Unit,
    string? PackageQuantity,
    string? PackageUnit,
    string? UnitPrice,
    string? PriceBasis,
    string? Total,
    string? RetailerName,
    string? ProductUrl,
    bool IsOptionalPriceExcluded);
