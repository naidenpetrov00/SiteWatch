using Application.Offers.Finalization;
using Application.Offers.Pricing;
using Application.Proposals;
using Domain.Entities;

namespace Infrastructure.Proposals;

internal sealed partial class ProposalService
{
    private async Task<ProposalRevisionDifferenceDto> LoadDifferenceAsync(
        Proposal current, Proposal baseRevision, CancellationToken token,
        Offer? currentSource = null, OfferFinalizationReadinessDto? readiness = null)
    {
        var baseline = await LoadProposalAsync(current.SiteId, baseRevision.Id, tracked: false, token);
        var baseSource = await offerService.LoadFinalizationOfferAsync(
            current.SiteId, baseline.SourceOfferId, tracked: false, token);
        currentSource ??= await offerService.LoadFinalizationOfferAsync(
            current.SiteId, current.SourceOfferId, tracked: false, token);

        var oldPositions = SnapshotPositions(baseline, baseSource).ToList();
        List<Position> newPositions;
        decimal? total;
        var partial = false;
        if (current.IssuedAt.HasValue)
        {
            newPositions = SnapshotPositions(current, currentSource).ToList();
            total = current.Total;
        }
        else
        {
            readiness ??= await offerService.EvaluateReadinessAsync(currentSource, token);
            newPositions = DraftPositions(currentSource).ToList();
            total = readiness.CommercialTotals.CombinedOfferTotal;
            partial = !readiness.RequiredPricingComplete || !readiness.OptionalPricingComplete
                || !readiness.CommercialTotals.ActivityPricingComplete || !readiness.CommercialTotals.ProductPricingComplete;
        }

        return new(ExactCommercialTotalsDto.FormatAmount(total),
            ExactCommercialTotalsDto.FormatAmount(total - baseline.Total), partial,
            ComparePositions(oldPositions, newPositions));
    }

    private static IReadOnlyList<ProposalPositionChangeDto> ComparePositions(
        List<Position> previous, List<Position> current)
    {
        var byIdentity = previous.Where(row => row.Key is not null).ToLookup(row => row.Key);
        var manualByValue = previous.Where(row => row.Kind.StartsWith("manual", StringComparison.Ordinal))
            .GroupBy(row => row.Values).ToDictionary(group => group.Key, group => new Queue<Position>(group));
        var matched = new HashSet<Guid>();
        var changes = new List<ProposalPositionChangeDto>();
        foreach (var row in current)
        {
            Position? old = null;
            if (row.Key is not null)
            {
                old = byIdentity[row.Key].FirstOrDefault(candidate => !matched.Contains(candidate.Id));
            }
            else if (row.Kind.StartsWith("manual", StringComparison.Ordinal) &&
                manualByValue.TryGetValue(row.Values, out var matches) && matches.TryDequeue(out var exactMatch))
            {
                old = exactMatch;
            }

            if (old is not null) matched.Add(old.Id);
            if (old?.Values != row.Values)
            {
                changes.Add(Change(old is null ? "Added" : "Changed", row.Kind, old, row));
            }
        }

        changes.AddRange(previous.Where(row => !matched.Contains(row.Id))
            .Select(row => Change("Removed", row.Kind, row, null)));
        return changes;

        static ProposalPositionChangeDto Change(string kind, string type, Position? before, Position? after) =>
            new(kind, type, after?.Id, before?.Values.Name, after?.Values.Name,
                ExactCommercialTotalsDto.FormatAmount(before?.Values.Total),
                ExactCommercialTotalsDto.FormatAmount(after?.Values.Total));
    }

    private static IEnumerable<Position> SnapshotPositions(Proposal proposal, Offer source)
    {
        var sections = source.Activities.SelectMany(activity => activity.Sections)
            .ToDictionary(section => section.Id, section => section.SourceSectionId);
        var products = ProductKeys(source);
        foreach (var activity in proposal.Activities)
        foreach (var section in activity.Sections)
        {
            var key = sections.GetValueOrDefault(section.SourceOfferActivitySectionId);
            yield return new(section.Id, "activity", key == Guid.Empty ? null : ("activity", key),
                new(ActivityName(activity.Name, section.Name), section.RequestedMeasurement, 0,
                    section.MeasurementUnit.ToString(), section.PricingMode.ToString(), section.PriceAmount,
                    section.CalculatedTotal, null, null, section.BasisQuantity));
        }
        foreach (var line in proposal.ProductLines)
        {
            var key = products.GetValueOrDefault(line.SourceOfferProductLineId);
            yield return new(line.Id, "material", key == Guid.Empty ? null : ("material", key),
                new(line.Title, line.RequiredQuantity, line.OptionalQuantity, line.PackageUnit?.ToString(),
                    line.SelectedPriceBasis?.ToString(), line.SelectedPriceAmount,
                    LineTotal(line.RequiredTotal, line.OptionalTotal), line.ProductId, line.SelectedRetailerId,
                    line.PackageQuantity, line.SelectedRetailerDisplayName));
        }
        foreach (var item in proposal.ManualItems)
        {
            yield return ManualPosition(item.Id, item.Kind.ToString(), item.Name, item.Quantity, item.Unit,
                item.UnitPrice, item.LineTotal);
        }
    }

    private static IEnumerable<Position> DraftPositions(Offer offer)
    {
        foreach (var activity in offer.Activities)
        foreach (var section in activity.Sections)
        {
            yield return new(section.Id, "activity", ("activity", section.SourceSectionId),
                new(ActivityName(activity.Name, section.Name), section.RequestedMeasurement, 0,
                    section.MeasurementUnit.ToString(), section.PricingMode?.ToString(), section.PriceAmount,
                    CalculateTotal(section.CalculatePriceTotal), null, null, section.BasisQuantity));
        }

        var products = ProductKeys(offer);
        foreach (var line in offer.ProductLines)
        {
            var key = products.GetValueOrDefault(line.Id);
            var price = line.PriceSelection;
            var total = price is null ? null : CalculateTotal(() => LineTotal(
                line.RequiredQuantity > 0 ? line.CalculatePriceTotal(line.RequiredQuantity, price.Amount, price.Basis) : null,
                line.OptionalQuantity > 0 ? line.CalculatePriceTotal(line.OptionalQuantity, price.Amount, price.Basis) : null));
            yield return new(line.Id, "material", key == Guid.Empty ? null : ("material", key),
                new(line.Title, line.RequiredQuantity, line.OptionalQuantity, line.PackageUnit?.ToString(),
                    price?.Basis.ToString(), price?.Amount, total, line.ProductId, price?.RetailerId,
                    line.PackageQuantity, price?.RetailerDisplayName));
        }

        foreach (var item in offer.ManualItems)
        {
            yield return ManualPosition(item.Id, item.Kind.ToString(), item.Name, item.Quantity, item.Unit,
                item.UnitPrice, CalculateTotal(() => item.CalculateLineTotal()));
        }
    }

    private static Dictionary<Guid, Guid> ProductKeys(Offer offer)
    {
        var requirements = offer.Activities.SelectMany(activity => activity.Sections)
            .SelectMany(section => section.ProductRequirements)
            .ToDictionary(requirement => requirement.Id, requirement => requirement.SourceRequirementId);
        return offer.ProductLines.ToDictionary(line => line.Id,
            line => requirements.GetValueOrDefault(line.OfferProductRequirementId));
    }

    private static string ActivityName(string activity, string? section) =>
        string.IsNullOrWhiteSpace(section) ? activity : $"{activity} · {section}";

    private static Position ManualPosition(Guid id, string kind, string name, decimal quantity, string unit,
        decimal price, decimal? total) =>
        new(id, $"manual-{kind.ToLowerInvariant()}", null,
            new(name, quantity, 0, unit, kind, price, total, null, null));

    private static decimal? LineTotal(decimal? required, decimal? optional) =>
        required.HasValue || optional.HasValue ? required.GetValueOrDefault() + optional.GetValueOrDefault() : null;

    private static decimal? CalculateTotal(Func<decimal?> calculate)
    {
        try
        {
            return calculate();
        }
        catch (Exception exception) when (exception is InvalidOperationException or ArgumentException or OverflowException)
        {
            return null;
        }
    }

    private sealed record Position(Guid Id, string Kind, (string, Guid)? Key, PositionValues Values);
    private sealed record PositionValues(string Name, decimal Quantity, decimal OptionalQuantity, string? Unit,
        string? Basis, decimal? Price, decimal? Total, Guid? ProductId, Guid? RetailerId,
        decimal? BasisQuantity = null, string? RetailerName = null);
}
