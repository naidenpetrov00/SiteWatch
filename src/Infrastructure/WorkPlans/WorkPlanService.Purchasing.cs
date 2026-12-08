using System.Data;
using Application.WorkPlans;
using Ardalis.GuardClauses;
using Domain.Entities;
using Domain.SeedWork.Enums;
using Microsoft.EntityFrameworkCore;

namespace Infrastructure.WorkPlans;

internal sealed partial class WorkPlanService
{
    public async Task<PurchasePreview> PreviewAsync(
        Guid siteId, Guid proposalId, PurchasePreviewRequest request, CancellationToken token)
    {
        await RequireAdminAsync();
        await using var transaction = await db.Database.BeginTransactionAsync(IsolationLevel.RepeatableRead, token);
        var plan = await LoadAsync(siteId, proposalId, false, token);
        var preview = await BuildPreviewAsync(plan, request, token);
        await transaction.CommitAsync(token);
        return preview;
    }

    public async Task ConfirmAsync(
        Guid siteId, Guid proposalId, ConfirmPurchaseRequest request, CancellationToken token)
    {
        await RequireAdminAsync();
        if (request.Review is null)
        {
            throw Invalid("review", "Review the selected purchase changes first.");
        }

        await UpdateAsync(siteId, proposalId, request.Review.Version, async plan =>
        {
            var preview = await BuildPreviewAsync(plan, request.Review, token);
            if (request.PreviewToken != preview.PreviewToken)
            {
                throw Changed();
            }

            if (!preview.CanConfirm)
            {
                throw Invalid("review", "Select verified purchase changes for the chosen method.");
            }

            var lists = await Lists.Where(list => list.ProposalId == proposalId).ToListAsync(token);
            var allocations = await Lines.Where(row => row.ProposalId == proposalId).ToListAsync(token);
            var rows = allocations.Where(row => row.Status == PurchaseStatus.Planned).ToDictionary(row => row.MaterialId);
            var openLists = lists.Where(list => !list.HasPlacedOrder).ToDictionary(list => list.RetailerId);
            var now = clock.GetUtcNow();
            var reviewedDelivery = preview.After.Where(list => !list.HasPlacedOrder)
                .ToDictionary(list => list.RetailerId, list => list.DeliveryCost);

            foreach (var review in preview.Rows)
            {
                if (review.Action == "Remove")
                {
                    var removed = rows[review.MaterialId];
                    Lines.Remove(removed);
                    allocations.Remove(removed);
                    continue;
                }

                if (review.Action != "Apply" || review.Proposed is not { } option)
                {
                    continue;
                }

                if (!openLists.TryGetValue(option.RetailerId, out var list))
                {
                    list = WorkPurchaseList.Create(proposalId, option.RetailerId, option.RetailerName, now);
                    Lists.Add(list);
                    lists.Add(list);
                    openLists.Add(option.RetailerId, list);
                }

                list.SetDelivery(reviewedDelivery[list.RetailerId]);

                if (!rows.TryGetValue(review.MaterialId, out var row))
                {
                    row = WorkPurchaseLine.Create(proposalId, review.MaterialId);
                    allocations.Add(row);
                    Lines.Add(row);
                }

                row.Plan(list.Id, option.Unit.Code, option.Unit.PackageSize, option.Unit.PackageUnit,
                    option.Unit.Whole, option.Quantity, option.UnitPrice, option.MaterialCost,
                    option.VerifiedQuantity!.Value, option.ObservationId, UserId, now);
            }

            var usedLists = allocations.Select(row => row.ListId).ToHashSet();
            Lists.RemoveRange(lists.Where(list => !list.HasPlacedOrder && !usedLists.Contains(list.Id)));
            plan.MarkChanged();
        }, token);
    }

    public Task AdvanceAsync(Guid siteId, Guid proposalId, Guid materialId, UpdatePurchaseStatusRequest request, CancellationToken token) =>
        AdvanceAsync(siteId, proposalId, materialId, false, request, token);

    public Task AdvanceAllocationAsync(Guid siteId, Guid proposalId, Guid allocationId, UpdatePurchaseStatusRequest request, CancellationToken token) =>
        AdvanceAsync(siteId, proposalId, allocationId, true, request, token);

    private async Task AdvanceAsync(
        Guid siteId, Guid proposalId, Guid id, bool byAllocation, UpdatePurchaseStatusRequest request, CancellationToken token)
    {
        await RequireAdminAsync();
        if (request.Status is not (nameof(PurchaseStatus.Ordered) or nameof(PurchaseStatus.Delivered)))
        {
            throw Invalid("status", "Select Ordered or Delivered.");
        }

        await UpdateAsync(siteId, proposalId, request.Version, async plan =>
        {
            var matches = await Lines.Where(row => row.ProposalId == proposalId
                && (byAllocation ? row.Id == id : row.MaterialId == id)).Take(2).ToListAsync(token);
            if (matches.Count > 1)
            {
                throw new WorkPlanConflictException("Select the specific purchase allocation before updating its status.");
            }

            var row = matches.SingleOrDefault() ?? throw new NotFoundException(nameof(WorkPurchaseLine), id.ToString());
            var next = Enum.Parse<PurchaseStatus>(request.Status);
            if (next == row.Status)
            {
                return;
            }

            if ((int)next != (int)row.Status + 1)
            {
                throw new WorkPlanConflictException("Purchase rows move from Planned to Ordered to Delivered.");
            }

            row.Advance(next, clock.GetUtcNow());
            if (next == PurchaseStatus.Ordered)
            {
                var list = await Lists.SingleAsync(item => item.Id == row.ListId && item.ProposalId == proposalId, token);
                list.MarkPlaced();
            }

            plan.MarkChanged();
        }, token);
    }

    private async Task<PurchasePreview> BuildPreviewAsync(
        WorkPlan plan, PurchasePreviewRequest request, CancellationToken token)
    {
        if (request.Version != plan.Version)
        {
            throw Changed();
        }

        ValidateReview(request);
        var before = await ReadListsAsync(plan.ProposalId, token);
        var upcomingListIds = before.Where(list => !list.HasPlacedOrder)
            .ToDictionary(list => list.RetailerId, list => (Guid?)list.Id);
        if (request.Delivery.Any(cost => cost.ListId != upcomingListIds.GetValueOrDefault(cost.RetailerId)))
        {
            throw Changed();
        }

        var current = before.SelectMany(list => list.Rows).Where(row => row.Status == nameof(PurchaseStatus.Planned))
            .ToDictionary(row => row.MaterialId);
        var scope = SupplementReadModel.Scope(plan.Proposal, await ReadSupplementsAsync(plan.ProposalId, token));
        var remaining = WithPurchaseCoverage(scope.Materials(), before)
            .Where(material => material.RemainingQuantity > 0).ToList();
        var remainingIds = remaining.Select(material => material.Id).ToHashSet();
        if (request.ApplyMaterialIds.Concat(request.RemoveMaterialIds).Concat(request.Choices.Select(choice => choice.MaterialId))
            .Concat(request.Evidence.Select(evidence => evidence.MaterialId)).Any(id => !remainingIds.Contains(id))
            || request.RemoveMaterialIds.Any(id => !current.ContainsKey(id)))
        {
            throw Invalid("materials", "Select only remaining purchase needs or remove existing Planned rows.");
        }

        var (options, retailers) = await OptionsAsync(remaining, current, request.Evidence, token);
        return PurchaseComparison.Review(request, before, remaining, options, retailers);
    }

    private async Task<(IReadOnlyList<PurchaseOption> Options, IReadOnlyList<PurchaseSupplier> Retailers)> OptionsAsync(
        IReadOnlyList<WorkMaterial> materials, IReadOnlyDictionary<Guid, PurchaseRow> current,
        IReadOnlyList<PurchaseEvidence> evidence, CancellationToken token)
    {
        var ids = materials.Where(material => material.ProductId.HasValue)
            .Select(material => material.ProductId!.Value).Distinct().ToList();
        var observations = await db.RetailerListings.AsNoTracking()
            .Where(listing => ids.Contains(listing.ProductId) && listing.IsActive && listing.Retailer.IsActive)
            .Select(listing => new
            {
                listing.ProductId,
                listing.RetailerId,
                listing.Product.PackageQuantity,
                listing.Product.PackageUnit,
                Latest = listing.PriceObservations.OrderByDescending(price => price.ObservedAt)
                    .ThenByDescending(price => price.RecordedAt).ThenByDescending(price => price.Id)
                    .Select(price => new { price.Id, price.Amount, price.CurrencyCode, price.Basis }).FirstOrDefault()
            }).ToListAsync(token);
        var retailerIds = observations.Select(item => item.RetailerId)
            .Concat(evidence.Select(item => item.RetailerId)).Concat(current.Values.Select(item => item.RetailerId))
            .Distinct().ToList();
        var retailers = await db.Retailers.AsNoTracking().Where(retailer => retailerIds.Contains(retailer.Id) && retailer.IsActive)
            .OrderBy(retailer => retailer.NormalizedName).ThenBy(retailer => retailer.Id)
            .Select(retailer => new PurchaseSupplier(retailer.Id, retailer.DisplayName, retailer.NormalizedName)).ToListAsync(token);
        var retailerById = retailers.ToDictionary(item => item.Id);
        var supplied = evidence.ToDictionary(item => (item.MaterialId, item.RetailerId, item.Unit));
        var quotesByMaterial = evidence.Where(item => item.QuotePrice.HasValue).ToLookup(item => item.MaterialId);
        var observationsByProduct = observations.ToLookup(item => item.ProductId);
        var options = new Dictionary<(Guid MaterialId, Guid RetailerId, PurchaseUnit Unit), PurchaseOption>();

        foreach (var material in materials)
        {
            var existing = current.GetValueOrDefault(material.Id);
            if (existing is { ObservationId: null } && retailerById.TryGetValue(existing.RetailerId, out var existingRetailer))
            {
                var existingUnit = new PurchaseUnit(existing.Unit, existing.PackageSize, existing.PackageUnit, existing.WholeUnits);
                if (QuoteQuantity(material, existingUnit) is { } quantity)
                {
                    Add(existingRetailer, existingUnit, quantity, existing.UnitPrice, null);
                }
            }

            foreach (var item in observationsByProduct[material.ProductId ?? Guid.Empty].Where(item =>
                item.PackageQuantity == material.PackageSize && item.PackageUnit?.ToCode() == material.PackageUnit
                && retailerById.ContainsKey(item.RetailerId)))
            {
                if (item.Latest is { CurrencyCode: "EUR" } price
                    && PurchaseComparison.CatalogUnit(material.PackageSize, material.PackageUnit, price.Basis.ToCode()) is { } unit)
                {
                    var quantity = material.RemainingQuantity / (unit.Unit.PackageSize ?? 1m);
                    Add(retailerById[item.RetailerId], unit.Unit, quantity, price.Amount, price.Id);
                }
            }

            foreach (var item in quotesByMaterial[material.Id])
            {
                if (!retailerById.TryGetValue(item.RetailerId, out var retailer) || QuoteQuantity(material, item.Unit) is not { } quantity)
                {
                    throw Invalid("evidence", "A quote requires an active retailer and a comparable selling unit.");
                }

                Add(retailer, item.Unit, quantity, item.QuotePrice!.Value, null);
            }

            void Add(PurchaseSupplier retailer, PurchaseUnit unit, decimal quantity, decimal price, Guid? observationId)
            {
                if (PurchaseComparison.Calculate(quantity, price, unit.Whole) is not { } amounts)
                {
                    return;
                }

                var key = (material.Id, retailer.Id, unit);
                var verified = supplied.TryGetValue(key, out var verification) ? verification.VerifiedQuantity
                    : existing is not null && existing.RetailerId == retailer.Id && existing.Unit == unit.Code
                        && existing.PackageSize == unit.PackageSize && existing.PackageUnit == unit.PackageUnit
                        && existing.WholeUnits == unit.Whole ? existing.VerifiedQuantity : (decimal?)null;
                var availability = !verified.HasValue ? PurchaseComparison.Unconfirmed
                    : verified.Value >= amounts.Quantity ? PurchaseComparison.Available : PurchaseComparison.Insufficient;
                options[key] = new PurchaseOption(material.Id, retailer.Id, retailer.Name, unit, observationId,
                    amounts.Quantity, material.RemainingQuantity, material.ComparableUnit, price, amounts.Cost,
                    verified, availability);
            }
        }

        return (options.Values.ToList(), retailers);
    }

    private static decimal? QuoteQuantity(WorkMaterial material, PurchaseUnit unit)
    {
        if (material.ProductId is null)
        {
            return unit.Code == material.Unit && unit.PackageSize is null && unit.PackageUnit is null
                ? material.RemainingQuantity : null;
        }

        if (unit.Code == "package" && unit.Whole && unit.PackageSize is { } size
            && size > 0 && size < 100_000_000_000_000_000_000m && decimal.Round(size, 8) == size
            && unit.PackageUnit == (material.PackageUnit ?? ProductPackageUnit.Piece.ToCode()))
        {
            if (unit.PackageUnit == ProductPackageUnit.Piece.ToCode() && size != decimal.Truncate(size))
            {
                return null;
            }

            try
            {
                return material.RemainingQuantity / size;
            }
            catch (OverflowException)
            {
                return null;
            }
        }

        if (PurchaseComparison.CatalogUnit(material.PackageSize, material.PackageUnit, unit.Code) is { } catalog
            && catalog.Unit == unit)
        {
            return material.RemainingQuantity / (unit.PackageSize ?? 1m);
        }

        return unit.Code == "m" && material.PackageUnit == "m" && material.PackageSize.HasValue
            && unit.PackageSize is null && unit.PackageUnit is null ? material.RemainingQuantity : null;
    }

    private static IReadOnlyList<WorkMaterial> WithPurchaseCoverage(
        IReadOnlyList<WorkMaterial> materials, IReadOnlyList<PurchaseList> lists, IReadOnlySet<Guid>? pendingMaterials = null)
    {
        var committed = lists.SelectMany(list => list.Rows).Where(row => row.Status != nameof(PurchaseStatus.Planned))
            .ToLookup(row => row.MaterialId);
        return materials.Select(material =>
        {
            var pendingRemoval = pendingMaterials?.Contains(material.Id) == true;
            try
            {
                var quantities = committed[material.Id].Select(row => ComparablePurchaseQuantity(material, row)).ToList();
                return material with
                {
                    RequiredQuantity = material.Quantity * (material.PackageSize ?? 1m),
                    CommittedQuantity = quantities.Sum(quantity => quantity ?? 0m),
                    RequiresUnitReview = quantities.Any(quantity => !quantity.HasValue),
                    PendingRemoval = pendingRemoval
                };
            }
            catch (OverflowException)
            {
                return material with { RequiresUnitReview = true, PendingRemoval = pendingRemoval };
            }
        }).ToList();
    }

    private static decimal? ComparablePurchaseQuantity(WorkMaterial material, PurchaseRow row)
    {
        if (row.PackageSize is { } size)
        {
            var basis = material.PackageUnit ?? ProductPackageUnit.Piece.ToCode();
            return row.Unit == "package" && material.ProductId.HasValue && row.PackageUnit == basis
                ? row.Quantity * size : null;
        }

        return row.Unit == material.ComparableUnit
            || (row.Unit == "item" && material.PackageUnit == ProductPackageUnit.Piece.ToCode()) ? row.Quantity : null;
    }

    private async Task<IReadOnlyList<PurchaseList>> ReadListsAsync(Guid proposalId, CancellationToken token,
        WorkPlanScope? scope = null, IReadOnlySet<Guid>? pendingMaterials = null)
    {
        var lists = await Lists.AsNoTracking().Where(list => list.ProposalId == proposalId)
            .OrderBy(list => list.CreatedAt).ThenBy(list => list.Id).ToListAsync(token);
        var rows = await Lines.AsNoTracking().Where(row => row.ProposalId == proposalId)
            .OrderBy(row => row.MaterialId).ThenBy(row => row.Id).ToListAsync(token);
        var byList = rows.ToLookup(row => row.ListId);
        return lists.Select(list => new PurchaseList(list.Id, list.RetailerId, list.RetailerName, list.DeliveryCost,
            list.CreatedAt, list.HasPlacedOrder, byList[list.Id].Select(row => new PurchaseRow(
                row.MaterialId, row.ListId, list.RetailerId, list.RetailerName, row.Unit, row.PackageSize,
                row.PackageUnit, row.WholeUnits, row.Quantity, row.UnitPrice, row.MaterialCost, row.VerifiedQuantity,
                row.ObservationId, row.Status.ToString(), row.OrderedAt, row.DeliveredAt)
            {
                Id = row.Id,
                VerifiedAt = row.VerifiedAt,
                VerifiedBy = row.VerifiedBy,
                AffectedBySupplementIds = scope?.MaterialChanges(row.MaterialId) ?? [],
                PendingRemoval = pendingMaterials?.Contains(row.MaterialId) == true
            }).ToList())).ToList();
    }

    private static void ValidateReview(PurchasePreviewRequest request)
    {
        if (request.Method is not (PurchaseComparison.Manual or PurchaseComparison.Complete or PurchaseComparison.PerMaterial))
        {
            throw Invalid("method", "Select a supported comparison method.");
        }

        if (request.Evidence is null || request.Choices is null || request.Delivery is null
            || request.ApplyMaterialIds is null || request.RemoveMaterialIds is null
            || request.Evidence.Any(item => item is null || item.Unit is null
                || item.QuotePrice.HasValue && !ValidAmount(item.QuotePrice.Value, false)
                || item.VerifiedQuantity is { } quantity && (quantity < 0 || decimal.Round(quantity, 8) != quantity
                    || quantity >= 100_000_000_000_000_000_000m))
            || request.Choices.Any(item => item is null || item.Unit is null)
            || request.Delivery.Any(item => item is null || item.Amount.HasValue && !ValidAmount(item.Amount.Value, true))
            || request.Evidence.DistinctBy(item => (item.MaterialId, item.RetailerId, item.Unit)).Count() != request.Evidence.Count
            || request.Choices.DistinctBy(item => item.MaterialId).Count() != request.Choices.Count
            || request.Delivery.DistinctBy(item => item.RetailerId).Count() != request.Delivery.Count
            || request.ApplyMaterialIds.Concat(request.RemoveMaterialIds).Distinct().Count()
                != request.ApplyMaterialIds.Count + request.RemoveMaterialIds.Count)
        {
            throw Invalid("review", "Check duplicate choices, quantities and EUR amounts.");
        }
    }

    private static bool ValidAmount(decimal amount, bool zeroAllowed) =>
        (zeroAllowed ? amount >= 0 : amount > 0) && amount <= PurchaseComparison.MaximumCost && decimal.Round(amount, 2) == amount;
}
