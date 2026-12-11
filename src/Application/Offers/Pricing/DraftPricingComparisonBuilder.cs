using Application.WorkPlans;
using Domain.Entities;

namespace Application.Offers.Pricing;

public static class DraftPricingComparisonBuilder
{
    public static DraftPricingReview Build(
        OfferPricingMatrixDto matrix, DraftPricingReviewRequest request, IReadOnlySet<Guid> compatibleLineIds,
        byte[] version)
    {
        var retailers = matrix.Retailers.Where(retailer => retailer.IsActive)
            .ToDictionary(retailer => retailer.RetailerId);
        var source = matrix.Products.Where(row => row.RequiredQuantity + row.OptionalQuantity > 0).ToList();
        var fractionalMetres = request.FractionalMetreObservationIds?.ToHashSet() ?? [];
        if (request.Choices.Any(choice => !retailers.ContainsKey(choice.RetailerId)
            || source.All(row => row.OfferProductLineId != choice.LineId)))
        {
            throw new OfferConflictException("A catalogue row or supplier changed. Run a new comparison.");
        }

        var options = source.ToDictionary(row => row.OfferProductLineId, row =>
        {
            if (!compatibleLineIds.Contains(row.OfferProductLineId))
            {
                return new List<DraftPriceOption>();
            }

            return row.RetailerPrices.Where(cell => cell.RetailerListingIsActive == true
                    && retailers.ContainsKey(cell.RetailerId) && cell.LatestObservation is { CurrencyCode: "EUR" })
                .Select(cell => DraftOption(row, cell, retailers[cell.RetailerId], fractionalMetres))
                .OfType<DraftPriceOption>().OrderBy(option => option.PurchaseCost)
                .ThenBy(option => Retailer.NormalizeNameKey(option.RetailerName), StringComparer.Ordinal)
                .ThenBy(option => option.RetailerId).ToList();
        });
        if (!fractionalMetres.IsSubsetOf(options.Values.SelectMany(list => list)
            .Where(option => option.CanSellFractionalMetres).Select(option => option.ObservationId)))
        {
            throw new OfferConflictException("A selling unit or its catalogue price changed. Run a new comparison.");
        }

        var coverage = retailers.Values.OrderBy(retailer => Retailer.NormalizeNameKey(retailer.DisplayName), StringComparer.Ordinal)
            .ThenBy(retailer => retailer.RetailerId).Select(retailer =>
                new DraftPricingCoverage(retailer.RetailerId, retailer.DisplayName,
                    source.Where(row => options[row.OfferProductLineId].All(option => option.RetailerId != retailer.RetailerId))
                        .Select(row => row.OfferProductLineId).ToList())).ToList();
        var groups = source.GroupBy(row => (row.ProductId, row.PackageQuantity, row.PackageUnit)).ToList();
        var completeCosts = coverage.Where(row => source.Count > 0 && row.MissingLineIds.Count == 0)
            .ToDictionary(row => row.RetailerId, row => groups.Sum(group => GroupCost(group, row.RetailerId)));
        coverage = coverage.Select(row => completeCosts.TryGetValue(row.RetailerId, out var cost)
            ? row with { CompletePurchaseCost = ExactCommercialTotalsDto.FormatAmount(cost) }
            : row).ToList();
        var completeRetailer = coverage.Where(row => completeCosts.ContainsKey(row.RetailerId))
            .OrderBy(row => completeCosts[row.RetailerId])
            .ThenBy(row => Retailer.NormalizeNameKey(row.RetailerName), StringComparer.Ordinal)
            .ThenBy(row => row.RetailerId).Select(row => (Guid?)row.RetailerId).FirstOrDefault();

        var choices = request.Choices.ToDictionary(choice => choice.LineId, choice => choice.RetailerId);
        var selected = new Dictionary<Guid, DraftPriceOption>();
        foreach (var group in groups)
        {
            var automatic = request.Method == PurchaseComparison.Complete ? completeRetailer
                : request.Method == PurchaseComparison.PerMaterial
                    ? options[group.First().OfferProductLineId]
                        .Where(option => group.All(row => options[row.OfferProductLineId].Any(candidate => candidate.RetailerId == option.RetailerId)))
                        .OrderBy(option => GroupCost(group, option.RetailerId))
                        .ThenBy(option => Retailer.NormalizeNameKey(option.RetailerName), StringComparer.Ordinal)
                        .ThenBy(option => option.RetailerId).Select(option => (Guid?)option.RetailerId).FirstOrDefault()
                    : null;
            foreach (var row in group)
            {
                var rowOptions = options[row.OfferProductLineId];
                DraftPriceOption? choice;
                if (choices.TryGetValue(row.OfferProductLineId, out var retailerId))
                {
                    choice = rowOptions.FirstOrDefault(option => option.RetailerId == retailerId);
                }
                else
                {
                    choice = rowOptions.FirstOrDefault(option => option.RetailerId == automatic);
                    if (choice is null && request.Method == PurchaseComparison.PerMaterial)
                    {
                        choice = rowOptions.FirstOrDefault();
                    }
                }

                if (choice is not null)
                {
                    selected.Add(row.OfferProductLineId, choice);
                }
            }
        }

        var rows = source.Select(row =>
        {
            var current = row.SelectedPrice;
            var proposed = selected.GetValueOrDefault(row.OfferProductLineId);
            var currentTotal = current is null ? (decimal?)null : (row.SelectedRequiredTotal ?? 0m) + (row.SelectedOptionalTotal ?? 0m);
            return new DraftPricingReviewRow(row.OfferProductLineId, row.Title,
                row.RequiredQuantity + row.OptionalQuantity, current?.RetailerId, current?.RetailerDisplayName,
                current?.Amount, current?.Basis, currentTotal, options[row.OfferProductLineId], proposed,
                proposed is not null && proposed.ObservationId != current?.RetailerPriceObservationId)
            {
                CurrentObservationId = current?.RetailerPriceObservationId,
                RequiredQuantity = row.RequiredQuantity,
                OptionalQuantity = row.OptionalQuantity,
                QuantityUnit = row.PackageQuantity.HasValue ? "packs" : "items"
            };
        }).ToList();
        var complete = source.Count > 0 && selected.Count == source.Count
            && selected.Values.Select(option => option.RetailerId).Distinct().Count() == 1;
        // Bind the selected subset to the prices shown in the comparison.
        var comparisonToken = PurchaseComparison.Fingerprint(new
        {
            matrix, rows, request.Method, request.Choices, request.FractionalMetreObservationIds, version
        });
        if (request.ComparisonToken is not null && request.ComparisonToken != comparisonToken)
        {
            throw new OfferConflictException("The draft quantities or prices changed. Run a new comparison.");
        }

        var apply = request.ApplyLineIds.ToHashSet();
        var changes = rows.Where(row => row.ChangesSelection).Select(row => row.LineId).ToHashSet();
        var canApply = apply.Count > 0 && request.ComparisonToken is not null && apply.IsSubsetOf(changes)
            && (request.Method != PurchaseComparison.Complete || (complete && apply.SetEquals(changes)));
        var (allocations, unestimated) = EstimateResult(source, selected, apply, fractionalMetres);
        var review = new DraftPricingReview(comparisonToken, string.Empty, request.Method, complete, canApply,
            allocations.Sum(allocation => allocation.Cost), allocations, unestimated, coverage, rows);
        return review with { PreviewToken = PurchaseComparison.Fingerprint(new { review, request }) };

        decimal GroupCost(IEnumerable<OfferPricingProductRowDto> group, Guid retailerId)
        {
            var first = group.First();
            var option = options[first.OfferProductLineId].First(item => item.RetailerId == retailerId);
            return DraftPurchase(first, group.Sum(row => row.RequiredQuantity + row.OptionalQuantity),
                option.UnitPrice, option.Basis, fractionalMetres.Contains(option.ObservationId))?.Cost
                ?? throw DraftInvalid("The combined purchase quantity or cost exceeds the supported range.");
        }
    }

    private static (IReadOnlyList<DraftPurchaseAllocation> Allocations, IReadOnlyList<Guid> Unestimated)
        EstimateResult(
            IReadOnlyList<OfferPricingProductRowDto> source, IReadOnlyDictionary<Guid, DraftPriceOption> selected,
            IReadOnlySet<Guid> apply, IReadOnlySet<Guid> fractionalMetres)
    {
        var allocations = new List<DraftPurchaseAllocation>();
        var unestimated = new List<Guid>();
        var terms = new List<(OfferPricingProductRowDto Row, EstimatePrice Price)>();
        foreach (var row in source)
        {
            if (apply.Contains(row.OfferProductLineId) && selected.TryGetValue(row.OfferProductLineId, out var proposed))
            {
                terms.Add((row, new EstimatePrice(proposed.RetailerId, proposed.RetailerName, proposed.UnitPrice,
                    proposed.Basis, fractionalMetres.Contains(proposed.ObservationId))));
            }
            else if (row.SelectedPrice is { CurrencyCode: "EUR" } current)
            {
                terms.Add((row, new EstimatePrice(current.RetailerId, current.RetailerDisplayName, current.Amount,
                    current.Basis, fractionalMetres.Contains(current.RetailerPriceObservationId))));
            }
            else
            {
                unestimated.Add(row.OfferProductLineId);
            }
        }

        // Aggregate only the rows that will actually share the same supplier and selling terms.
        foreach (var group in terms.GroupBy(item => (
            item.Row.ProductId, item.Row.PackageQuantity, item.Row.PackageUnit, item.Price.RetailerId,
            item.Price.Amount, item.Price.Basis, item.Price.FractionalMetres)))
        {
            var first = group.First();
            var ids = group.Select(item => item.Row.OfferProductLineId).ToList();
            var demand = group.Sum(item => item.Row.RequiredQuantity + item.Row.OptionalQuantity);
            if (DraftPurchase(first.Row, demand, group.Key.Amount, group.Key.Basis,
                group.Key.FractionalMetres) is { } purchase)
            {
                allocations.Add(new DraftPurchaseAllocation(first.Row.Title, first.Price.RetailerName, ids,
                    purchase.Quantity, purchase.Unit, purchase.Cost));
            }
            else
            {
                unestimated.AddRange(ids);
            }
        }

        return (allocations, unestimated);
    }

    private sealed record EstimatePrice(Guid RetailerId, string RetailerName, decimal Amount, string Basis, bool FractionalMetres);

    private static DraftPriceOption? DraftOption(
        OfferPricingProductRowDto row, OfferRetailerPriceCellDto cell, OfferPricingRetailerDto retailer,
        IReadOnlySet<Guid> fractionalMetres)
    {
        var price = cell.LatestObservation!;
        if (row.RequiredQuantity > 0 && !cell.ComparableRequiredTotal.HasValue
            || row.OptionalQuantity > 0 && !cell.ComparableOptionalTotal.HasValue
            || DraftPurchase(row, row.RequiredQuantity + row.OptionalQuantity, price.Amount, price.Basis,
                fractionalMetres.Contains(price.Id)) is not { } purchase)
        {
            return null;
        }

        return new DraftPriceOption(retailer.RetailerId, retailer.DisplayName, price.Id, price.Amount, price.Basis,
            purchase.Cost, (cell.ComparableRequiredTotal ?? 0m) + (cell.ComparableOptionalTotal ?? 0m),
            CanSellMetres(row, price.Basis))
        {
            RequiredPurchaseCost = row.RequiredQuantity > 0
                ? ExactCommercialTotalsDto.FormatAmount(DraftPurchase(row, row.RequiredQuantity, price.Amount,
                    price.Basis, fractionalMetres.Contains(price.Id))?.Cost)
                : null
        };
    }

    private static (decimal Quantity, decimal Cost, string Unit)? DraftPurchase(
        OfferPricingProductRowDto row, decimal demand, decimal price, string basis, bool fractionalMetres)
    {
        if (fractionalMetres && CanSellMetres(row, basis))
        {
            // The observation is per configured package. The supplier sells its equivalent by the metre.
            return PurchaseComparison.Calculate(demand, price, false) is { } purchase
                ? (decimal.Round(demand * row.PackageQuantity!.Value, 8, MidpointRounding.AwayFromZero),
                    purchase.Cost, "m")
                : null;
        }

        return PurchaseComparison.CatalogUnit(row.PackageQuantity, row.PackageUnit, basis) is { } unit
            && PurchaseComparison.Calculate(demand * unit.Multiplier, price, unit.Unit.Whole) is { } amounts
            ? (amounts.Quantity, amounts.Cost, unit.Unit.Code)
            : null;
    }

    private static bool CanSellMetres(OfferPricingProductRowDto row, string basis) =>
        basis == "package" && row.PackageUnit == "m" && row.PackageQuantity > 0;

    private static FluentValidation.ValidationException DraftInvalid(string message) =>
        new([new FluentValidation.Results.ValidationFailure("review", message)]);
}
