using Domain.Entities;
using Domain.SeedWork.Enums;
using Application.Offers.Pricing;

namespace Application.Offers.Finalization;

/// <summary>Identifies an Offer product in finalization readiness details.</summary>
public sealed record OfferReadinessProductDto(
    Guid OfferProductLineId,
    int ProductNumberId,
    string Title);

/// <summary>Identifies an Offer activity section in finalization readiness details.</summary>
public sealed record OfferReadinessActivitySectionDto(
    Guid OfferActivitySectionId,
    int ActivityNumberId,
    string ActivityName,
    string? SectionName);

/// <summary>Identifies an Offer Product Requirement without a selected Product.</summary>
public sealed record OfferReadinessRequirementDto(
    Guid OfferProductRequirementId,
    int ActivityNumberId,
    string ActivityName,
    string? SectionName,
    string ProductTypeName);

/// <summary>Describes whether the current persisted Offer can be finalized.</summary>
public sealed record OfferFinalizationReadinessDto(
    Guid OfferId,
    string Status,
    string CurrencyCode,
    int SelectedActivityCount,
    int ActivitySectionCount,
    int ActivitySectionsWithPricing,
    IReadOnlyList<OfferReadinessActivitySectionDto> ActivitySectionsMissingPricing,
    IReadOnlyList<OfferReadinessActivitySectionDto> ActivitySectionsWithInvalidPricing,
    int RequiredProductCount,
    IReadOnlyList<OfferReadinessRequirementDto> RequiredProductRequirementsMissingSelections,
    int OptionalProductCount,
    IReadOnlyList<OfferReadinessRequirementDto> OptionalProductRequirementsMissingSelections,
    int RequiredProductsWithSelectedPrices,
    IReadOnlyList<OfferReadinessProductDto> RequiredProductsMissingSelectedPrices,
    IReadOnlyList<OfferReadinessProductDto> RequiredProductsWithInvalidTotals,
    IReadOnlyList<OfferReadinessProductDto> OptionalProductsMissingSelectedPrices,
    IReadOnlyList<OfferReadinessProductDto> OptionalProductsWithInvalidTotals,
    decimal? SelectedRequiredTotal,
    decimal? SelectedOptionalTotal,
    bool RequiredPricingComplete,
    bool OptionalPricingComplete,
    bool DiscountsValid,
    OfferCommercialTotalsDto CommercialTotals,
    IReadOnlyList<OfferReadinessProductDto> SelectedPricesWithNewerObservations,
    int UnfinishedOnlinePriceCollectionRunCount,
    bool CanFinalize,
    IReadOnlyList<string> BlockingReasons,
    IReadOnlyList<string> Warnings)
{
    public string? ReviewVersion { get; init; }
}

public static class OfferFinalizationReadiness
{
    public static OfferFinalizationReadinessDto Evaluate(
        Offer offer,
        IReadOnlySet<Guid> linesWithNewerObservations,
        int unfinishedOnlinePriceCollectionRunCount)
    {
        ArgumentNullException.ThrowIfNull(offer);
        ArgumentNullException.ThrowIfNull(linesWithNewerObservations);
        ArgumentOutOfRangeException.ThrowIfNegative(unfinishedOnlinePriceCollectionRunCount);

        var missingRequired = new List<OfferReadinessProductDto>();
        var invalidRequired = new List<OfferReadinessProductDto>();
        var missingOptional = new List<OfferReadinessProductDto>();
        var invalidOptional = new List<OfferReadinessProductDto>();
        var missingActivityPricing = new List<OfferReadinessActivitySectionDto>();
        var invalidActivityPricing = new List<OfferReadinessActivitySectionDto>();
        var newer = new List<OfferReadinessProductDto>();
        var missingRequiredSelections = new List<OfferReadinessRequirementDto>();
        var missingOptionalSelections = new List<OfferReadinessRequirementDto>();
        decimal? requiredSubtotal = 0m;
        decimal? optionalSubtotal = null;
        var requiredOverflow = false;
        var optionalOverflow = false;
        var commercial = OfferCommercialTotals.Calculate(offer);

        foreach (var activity in offer.Activities
                     .OrderBy(item => item.SortOrder)
                     .ThenBy(item => item.Id))
        {
            foreach (var section in activity.Sections
                         .OrderBy(item => item.SortOrder)
                         .ThenBy(item => item.Id))
            {
                var item = new OfferReadinessActivitySectionDto(
                    section.Id,
                    activity.ActivityNumberId,
                    activity.Name,
                    section.Name);
                foreach (var requirement in section.ProductRequirements
                             .Where(requirement => requirement.ProductLine is null)
                             .OrderBy(requirement => requirement.SortOrder)
                             .ThenBy(requirement => requirement.Id))
                {
                    var missingSelection = new OfferReadinessRequirementDto(
                        requirement.Id,
                        activity.ActivityNumberId,
                        activity.Name,
                        section.Name,
                        requirement.ProductTypeName);
                    if (requirement.IsRequired)
                    {
                        missingRequiredSelections.Add(missingSelection);
                    }
                    else
                    {
                        missingOptionalSelections.Add(missingSelection);
                    }
                }
                if (!section.PricingMode.HasValue)
                {
                    missingActivityPricing.Add(item);
                    continue;
                }

                try
                {
                    if (section.CalculatePriceTotal() is not >= 0m)
                    {
                        invalidActivityPricing.Add(item);
                    }
                }
                catch (Exception exception) when (
                    exception is InvalidOperationException or OverflowException)
                {
                    invalidActivityPricing.Add(item);
                }

            }
        }

        var lines = offer.ProductLines
            .OrderBy(line => line.ProductNumberId)
            .ThenBy(line => line.Id)
            .ToList();
        foreach (var line in lines)
        {
            var product = new OfferReadinessProductDto(
                line.Id,
                line.ProductNumberId,
                line.Title);
            var selection = line.PriceSelection;
            if (selection is null)
            {
                if (line.RequiredQuantity > 0m) missingRequired.Add(product);
                if (line.OptionalQuantity > 0m) missingOptional.Add(product);
                continue;
            }

            if (linesWithNewerObservations.Contains(line.Id))
            {
                newer.Add(product);
            }

            if (line.RequiredQuantity > 0m)
            {
                if (TryTotal(line, line.RequiredQuantity, out var total))
                {
                    requiredSubtotal = Add(requiredSubtotal, total, ref requiredOverflow);
                }
                else
                {
                    invalidRequired.Add(product);
                }
            }

            if (line.OptionalQuantity > 0m)
            {
                if (TryTotal(line, line.OptionalQuantity, out var total))
                {
                    optionalSubtotal = Add(optionalSubtotal, total, ref optionalOverflow);
                }
                else
                {
                    invalidOptional.Add(product);
                }
            }
        }

        var reasons = new List<string>();
        if (offer.Status != OfferStatus.Draft)
        {
            reasons.Add("Only draft offers can be finalized.");
        }
        if (!offer.HasActivity)
        {
            reasons.Add("Select at least one activity before finalizing.");
        }
        foreach (var section in missingActivityPricing)
        {
            reasons.Add(
                $"Activity #{section.ActivityNumberId} · {section.ActivityName} · {section.SectionName ?? "Measurement"} needs pricing or must be marked free.");
        }
        foreach (var section in invalidActivityPricing)
        {
            reasons.Add(
                $"Activity #{section.ActivityNumberId} · {section.ActivityName} · {section.SectionName ?? "Measurement"} has invalid pricing.");
        }
        if (commercial.ActivityTotalFailed)
        {
            reasons.Add("The activity EUR total exceeds the supported range.");
        }
        if (!commercial.DiscountsValid)
        {
            reasons.Add("Both Offer discounts must be percentages from 0 through 100.");
        }
        if (commercial.CombinedTotalFailed)
        {
            reasons.Add("The combined Offer EUR total exceeds the supported range.");
        }
        if (commercial.ManualItemTotalFailed)
        {
            reasons.Add("A manual item has invalid pricing or the Offer exceeds the supported EUR range.");
        }
        foreach (var product in missingRequired)
        {
            reasons.Add($"Required product #{product.ProductNumberId} · {product.Title} needs a selected price.");
        }
        foreach (var requirement in missingRequiredSelections)
        {
            reasons.Add(
                $"Activity #{requirement.ActivityNumberId} · {requirement.ActivityName} · {requirement.SectionName ?? "Measurement"} needs a required Product for {requirement.ProductTypeName}.");
        }
        foreach (var requirement in missingOptionalSelections)
        {
            reasons.Add(
                $"Activity #{requirement.ActivityNumberId} · {requirement.ActivityName} · {requirement.SectionName ?? "Measurement"} needs an optional Product for {requirement.ProductTypeName}.");
        }
        foreach (var product in invalidRequired)
        {
            reasons.Add($"Required product #{product.ProductNumberId} · {product.Title} has a selected price that cannot produce a valid EUR total.");
        }
        if (requiredOverflow)
        {
            reasons.Add("The selected required EUR total exceeds the supported range.");
        }
        if (unfinishedOnlinePriceCollectionRunCount > 0)
        {
            reasons.Add(
                $"Wait for {unfinishedOnlinePriceCollectionRunCount} online price collection run(s) to finish before finalizing.");
        }

        var warnings = new List<string>();
        foreach (var product in missingOptional)
        {
            warnings.Add($"Optional product #{product.ProductNumberId} · {product.Title} has no selected price.");
        }
        foreach (var product in invalidOptional)
        {
            warnings.Add($"Optional product #{product.ProductNumberId} · {product.Title} has a selected price that cannot produce a valid EUR total.");
        }
        if (optionalOverflow)
        {
            warnings.Add("The selected optional EUR total exceeds the supported range.");
        }
        if (commercial.OptionalProductTotalFailed
            && !warnings.Contains("The selected optional EUR total exceeds the supported range."))
        {
            warnings.Add("The selected optional EUR total cannot be calculated.");
        }
        if (commercial.OptionalProductTotalFailed
            && commercial.Totals.CombinedOfferTotal is null)
        {
            warnings.Add(
                "The combined Offer total is unavailable because an optional product total failed.");
        }
        foreach (var product in newer)
        {
            warnings.Add($"Selected price for product #{product.ProductNumberId} · {product.Title} has a newer retailer observation.");
        }

        return new OfferFinalizationReadinessDto(
            offer.Id,
            offer.Status.ToString(),
            RetailerPriceObservation.EuroCurrencyCode,
            offer.Activities.Count + offer.ManualItems.Count(item => item.Kind == OfferManualItemKind.Activity),
            offer.Activities.Sum(activity => activity.Sections.Count),
            offer.Activities.Sum(activity =>
                activity.Sections.Count(section => section.PricingMode.HasValue)),
            missingActivityPricing,
            invalidActivityPricing,
            offer.Activities
                .SelectMany(activity => activity.Sections)
                .SelectMany(section => section.ProductRequirements)
                .Count(requirement => requirement.IsRequired),
            missingRequiredSelections,
            offer.Activities
                .SelectMany(activity => activity.Sections)
                .SelectMany(section => section.ProductRequirements)
                .Count(requirement => !requirement.IsRequired),
            missingOptionalSelections,
            lines.Count(line => line.RequiredQuantity > 0m && line.PriceSelection is not null),
            missingRequired,
            invalidRequired,
            missingOptional,
            invalidOptional,
            requiredSubtotal,
            optionalSubtotal,
            missingRequiredSelections.Count == 0
                && missingRequired.Count == 0
                && invalidRequired.Count == 0
                && !requiredOverflow,
            missingOptionalSelections.Count == 0
                && missingOptional.Count == 0
                && invalidOptional.Count == 0
                && !optionalOverflow,
            commercial.DiscountsValid,
            commercial.Totals,
            newer,
            unfinishedOnlinePriceCollectionRunCount,
            reasons.Count == 0,
            reasons,
            warnings);
    }

    private static bool TryTotal(
        OfferProductLine line,
        decimal quantity,
        out decimal total)
    {
        var selection = line.PriceSelection!;
        total = 0m;
        if (selection.Amount <= 0m
            || selection.CurrencyCode != RetailerPriceObservation.EuroCurrencyCode)
        {
            return false;
        }

        try
        {
            total = line.CalculatePriceTotal(quantity, selection.Amount, selection.Basis);
            return total > 0m;
        }
        catch (Exception exception) when (
            exception is InvalidOperationException
                or ArgumentOutOfRangeException
                or OverflowException)
        {
            return false;
        }
    }

    private static decimal? Add(
        decimal? subtotal,
        decimal amount,
        ref bool overflow)
    {
        if (overflow) return null;
        try
        {
            return (subtotal ?? 0m) + amount;
        }
        catch (OverflowException)
        {
            overflow = true;
            return null;
        }
    }
}
