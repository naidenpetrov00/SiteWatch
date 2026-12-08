using Domain.Entities;

namespace Application.WorkPlans;

/// <summary>Identifies a supplier eligible for the current purchase comparison.</summary>
public sealed record PurchaseSupplier(Guid Id, string Name, string SortName);

public static partial class PurchaseComparison
{
    public static PurchasePreview Review(
        PurchasePreviewRequest request, IReadOnlyList<PurchaseList> before,
        IReadOnlyList<WorkMaterial> remaining, IReadOnlyList<PurchaseOption> options,
        IReadOnlyList<PurchaseSupplier> retailers)
    {
        var current = before.SelectMany(list => list.Rows).Where(row => row.Status == nameof(PurchaseStatus.Planned))
            .ToDictionary(row => row.MaterialId);
        var names = retailers.ToDictionary(retailer => retailer.Id, retailer => retailer.SortName);
        var byMaterial = options.OrderBy(option => option.MaterialCost)
            .ThenBy(option => names[option.RetailerId], StringComparer.Ordinal)
            .ThenBy(option => option.RetailerId).ThenBy(option => option.Unit.Code, StringComparer.Ordinal)
            .ThenBy(option => option.Unit.PackageSize).ThenBy(option => option.Unit.Whole)
            .ToLookup(option => option.MaterialId);
        var coverage = retailers.Select(retailer =>
        {
            var available = remaining.Where(material => byMaterial[material.Id].Any(option =>
                option.RetailerId == retailer.Id && option.Availability == Available)).Select(material => material.Id).ToHashSet();
            var gaps = remaining.Where(material => !available.Contains(material.Id)).ToList();
            return new PurchaseCoverage(retailer.Id, retailer.Name,
                gaps.Where(material => !byMaterial[material.Id].Any(option => option.RetailerId == retailer.Id)).Select(material => material.Id).ToArray(),
                gaps.Where(material => byMaterial[material.Id].Any(option => option.RetailerId == retailer.Id
                    && option.Availability == Unconfirmed)).Select(material => material.Id).ToArray(),
                gaps.Where(material => byMaterial[material.Id].Any(option => option.RetailerId == retailer.Id)
                    && byMaterial[material.Id].Where(option => option.RetailerId == retailer.Id)
                        .All(option => option.Availability == Insufficient)).Select(material => material.Id).ToArray());
        }).ToList();

        var completeRetailer = RankComplete(coverage.Where(row => row.UnconfirmedAvailability.Count == 0), false);
        var indicativeRetailer = RankComplete(coverage.Where(row => row.UnconfirmedAvailability.Count > 0), true);
        var choices = request.Choices.ToDictionary(choice => choice.MaterialId);
        var rows = remaining.Select(material =>
        {
            var candidates = byMaterial[material.Id].Where(option => option.Availability != Insufficient).ToList();
            var choice = choices.GetValueOrDefault(material.Id);
            var selected = choice is not null
                ? candidates.FirstOrDefault(option => option.RetailerId == choice.RetailerId && option.Unit == choice.Unit)
                : request.Method switch
                {
                    PerMaterial => candidates.FirstOrDefault(option => option.Availability == Available)
                        ?? candidates.FirstOrDefault(),
                    Complete when completeRetailer.HasValue => candidates.FirstOrDefault(option =>
                        option.RetailerId == completeRetailer.Value && option.Availability == Available),
                    Complete when indicativeRetailer.HasValue => candidates.FirstOrDefault(option =>
                        option.RetailerId == indicativeRetailer.Value),
                    _ => null
                };
            var action = request.RemoveMaterialIds.Contains(material.Id) ? "Remove"
                : request.ApplyMaterialIds.Contains(material.Id) ? "Apply" : "Keep";
            return new PurchaseReviewRow(material.Id, byMaterial[material.Id].ToArray(), selected,
                current.GetValueOrDefault(material.Id), action);
        }).ToList();

        var applying = rows.Where(row => row.Action == "Apply").ToList();
        var canConfirm = (applying.Count > 0 || request.RemoveMaterialIds.Count > 0)
            && applying.All(row => row.Proposed?.Availability == Available)
            && (request.Method != Complete
                || (applying.Count == remaining.Count && applying.Select(row => row.Proposed!.RetailerId).Distinct().Count() == 1));
        var after = Project(before, rows, request.Delivery);
        var preview = new PurchasePreview(string.Empty, canConfirm, completeRetailer, indicativeRetailer,
            coverage, rows, before, after, Summarize(before), Summarize(after));
        return preview with { PreviewToken = Fingerprint(new { request, preview }) };

        Guid? RankComplete(IEnumerable<PurchaseCoverage> candidates, bool indicative)
        {
            if (remaining.Count == 0)
            {
                return null;
            }

            return candidates.Where(row => row.MissingPrice.Count == 0 && row.InsufficientAvailability.Count == 0)
                .Select(row => new
                {
                    row.RetailerId,
                    Cost = remaining.Sum(material => byMaterial[material.Id].First(option =>
                        option.RetailerId == row.RetailerId && (option.Availability == Available
                            || (indicative && option.Availability == Unconfirmed))).MaterialCost)
                })
                .OrderBy(row => row.Cost).ThenBy(row => names[row.RetailerId], StringComparer.Ordinal)
                .ThenBy(row => row.RetailerId).Select(row => (Guid?)row.RetailerId).FirstOrDefault();
        }
    }

    private static IReadOnlyList<PurchaseList> Project(
        IReadOnlyList<PurchaseList> before, IReadOnlyList<PurchaseReviewRow> review, IReadOnlyList<PurchaseDelivery> costs)
    {
        var reviewed = review.Where(row => row.Action == "Remove" || row.Action == "Apply"
            && row.Proposed?.Availability == Available).ToList();
        var changed = reviewed.Select(row => row.MaterialId).ToHashSet();
        var planned = before.SelectMany(list => list.Rows).Where(row => row.Status == nameof(PurchaseStatus.Planned))
            .ToDictionary(row => row.MaterialId);
        var after = before.Select(list => list with
        {
            Rows = list.Rows.Where(row => row.Status != nameof(PurchaseStatus.Planned) || !changed.Contains(row.MaterialId)).ToList()
        }).ToList();
        var delivery = costs.ToDictionary(item => (item.RetailerId, item.ListId));
        foreach (var group in reviewed.Where(row => row.Action == "Apply").Select(row => row.Proposed!).GroupBy(option => option.RetailerId))
        {
            var index = after.FindIndex(list => list.RetailerId == group.Key && !list.HasPlacedOrder);
            var list = index >= 0 ? after[index] : new PurchaseList(Guid.Empty, group.Key,
                group.First().RetailerName, null, DateTimeOffset.MinValue, false, []);
            var projected = list with
            {
                DeliveryCost = delivery.TryGetValue((group.Key, index >= 0 ? list.Id : (Guid?)null), out var shipping)
                    ? shipping.Amount : list.DeliveryCost,
                Rows = list.Rows.Concat(group.Select(option => new PurchaseRow(
                    option.MaterialId, list.Id, option.RetailerId, option.RetailerName, option.Unit.Code,
                    option.Unit.PackageSize, option.Unit.PackageUnit, option.Unit.Whole, option.Quantity,
                    option.UnitPrice, option.MaterialCost, option.VerifiedQuantity!.Value, option.ObservationId,
                    nameof(PurchaseStatus.Planned), null, null)
                {
                    Id = planned.GetValueOrDefault(option.MaterialId)?.Id ?? option.MaterialId
                })).ToList()
            };
            if (index >= 0)
            {
                after[index] = projected;
            }
            else
            {
                after.Add(projected);
            }
        }

        return after.Where(list => list.Rows.Count > 0).ToList();
    }

    public static PurchaseProjection Summarize(IReadOnlyList<PurchaseList> lists)
    {
        var upcoming = lists.Where(list => !list.HasPlacedOrder && list.Rows.Any(row => row.Status == nameof(PurchaseStatus.Planned))).ToList();
        return new PurchaseProjection(lists.SelectMany(list => list.Rows).Sum(row => row.MaterialCost), lists.Sum(list => list.DeliveryCost ?? 0),
            lists.Count(list => !list.DeliveryCost.HasValue),
            lists.Count(list => list.Rows.Any(row => row.Status == nameof(PurchaseStatus.Planned))))
        {
            KnownUpcomingDelivery = upcoming.Sum(list => list.DeliveryCost ?? 0),
            UnknownUpcomingDeliveryCount = upcoming.Count(list => !list.DeliveryCost.HasValue)
        };
    }
}
