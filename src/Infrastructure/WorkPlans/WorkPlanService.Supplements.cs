using System.Globalization;
using System.Text.Json;
using System.Text.RegularExpressions;
using Application.WorkPlans;
using Ardalis.GuardClauses;
using Domain.Entities;
using Domain.SeedWork.Enums;
using Microsoft.EntityFrameworkCore;

namespace Infrastructure.WorkPlans;

internal sealed partial class WorkPlanService
{
    public async Task<IReadOnlyList<AdminSupplement>> ListSupplementsAsync(
        Guid siteId, Guid proposalId, CancellationToken token)
    {
        await RequireAdminAsync();
        await LoadAsync(siteId, proposalId, false, token);
        return (await ReadSupplementsAsync(proposalId, token)).Select(AdminDetails).ToList();
    }

    public async Task<AdminSupplement> GetSupplementAsync(Guid siteId, Guid proposalId, Guid id, CancellationToken token)
    {
        await RequireAdminAsync();
        await LoadAsync(siteId, proposalId, false, token);
        return AdminDetails(await FindSupplementAsync(proposalId, id, token));
    }

    public async Task<AdminSupplement> CreateSupplementAsync(
        Guid siteId, Guid proposalId, SupplementDraftRequest request, CancellationToken token)
    {
        await RequireAdminAsync();
        return await WriteAsync(async () =>
        {
            var plan = await LoadAsync(siteId, proposalId, true, token);
            var previous = await ReadSupplementsAsync(proposalId, token);
            if (previous.Any(item => item.Status == SupplementStatus.Draft))
            {
                throw new WorkPlanConflictException("Open the existing supplement draft.");
            }

            var item = ProposalSupplement.Create(proposalId, UserId, clock.GetUtcNow());
            await SaveDraftAsync(plan, item, request, previous, token);
            Supplements.Add(item);
            return AdminDetails(item);
        }, token);
    }

    public async Task<AdminSupplement> SaveSupplementAsync(
        Guid siteId, Guid proposalId, Guid id, SupplementDraftRequest request, CancellationToken token)
    {
        await RequireAdminAsync();
        return await WriteAsync(async () =>
        {
            var plan = await LoadAsync(siteId, proposalId, true, token);
            var item = await FindSupplementAsync(proposalId, id, token);
            RequireDraft(item, request.Version);
            await SaveDraftAsync(plan, item, request, await ReadSupplementsAsync(proposalId, token), token);
            return AdminDetails(item);
        }, token);
    }

    public async Task DeleteSupplementAsync(Guid siteId, Guid proposalId, Guid id, Guid version, CancellationToken token)
    {
        await RequireAdminAsync();
        await WriteAsync(async () =>
        {
            await LoadAsync(siteId, proposalId, true, token);
            var item = await FindSupplementAsync(proposalId, id, token);
            RequireDraft(item, version);
            Supplements.Remove(item);
            return true;
        }, token);
    }

    public async Task<SupplementReview> ReviewSupplementAsync(Guid siteId, Guid proposalId, Guid id, CancellationToken token)
    {
        await RequireAdminAsync();
        return await WriteAsync(async () =>
        {
            var plan = await LoadAsync(siteId, proposalId, true, token);
            var item = await FindSupplementAsync(proposalId, id, token);
            RequireDraft(item, item.Version);
            return await BuildSupplementReviewAsync(plan, item, await ReadSupplementsAsync(proposalId, token), token);
        }, token);
    }

    public async Task<AdminSupplement> SendSupplementAsync(
        Guid siteId, Guid proposalId, Guid id, SendSupplementRequest request, CancellationToken token)
    {
        await RequireAdminAsync();
        return await WriteAsync(async () =>
        {
            var plan = await LoadAsync(siteId, proposalId, true, token);
            var item = await FindSupplementAsync(proposalId, id, token);
            RequireDraft(item, item.Version);
            var previous = await ReadSupplementsAsync(proposalId, token);
            if (previous.Any(candidate => candidate.Status == SupplementStatus.Pending))
            {
                throw new WorkPlanConflictException("Wait for a response or withdraw the pending supplement.");
            }

            if (!await HasSiteAccessAsync(siteId, plan.Proposal.RecipientUserId, token))
            {
                throw new WorkPlanConflictException("The Proposal recipient no longer has access to this Site.");
            }

            var review = await BuildSupplementReviewAsync(plan, item, previous, token);
            if (review.ReviewToken != request.ReviewToken)
            {
                throw new WorkPlanConflictException("The agreement, progress or purchasing changed. Review the supplement again before sending.");
            }

            item.Send(CurrentTotal(plan, previous), UserId, clock.GetUtcNow());
            plan.MarkChanged();
            return AdminDetails(item);
        }, token);
    }

    public async Task<AdminSupplement> WithdrawSupplementAsync(Guid siteId, Guid proposalId, Guid id, CancellationToken token)
    {
        await RequireAdminAsync();
        return await WriteAsync(async () =>
        {
            var plan = await LoadAsync(siteId, proposalId, true, token);
            var item = await FindSupplementAsync(proposalId, id, token);
            if (item.Status != SupplementStatus.Withdrawn)
            {
                RequirePending(item);
                item.Close(SupplementStatus.Withdrawn, UserId, clock.GetUtcNow());
                plan.MarkChanged();
            }

            return AdminDetails(item);
        }, token);
    }

    public Task<ClientAgreement> DecideSupplementAsync(
        Guid siteId, Guid proposalId, Guid id, DecideSupplementRequest request, CancellationToken token)
    {
        var decision = request.Decision switch
        {
            "Approved" => SupplementStatus.Approved,
            "Declined" => SupplementStatus.Declined,
            _ => throw Invalid("decision", "Select Approve or Decline.")
        };
        return WriteAsync(async () =>
        {
            var userId = UserId;
            var plan = await LoadAsync(siteId, proposalId, true, token);
            if (plan.Proposal.RecipientUserId != userId || !await HasSiteAccessAsync(siteId, userId, token))
            {
                throw new NotFoundException(nameof(ProposalSupplement), id.ToString());
            }

            var item = await FindSupplementAsync(proposalId, id, token);
            if (item.Status == SupplementStatus.Draft)
            {
                throw new NotFoundException(nameof(ProposalSupplement), id.ToString());
            }

            var previous = await ReadSupplementsAsync(proposalId, token);
            if (item.Status == decision)
            {
                return SupplementReadModel.Client(plan.Proposal.Total, previous);
            }

            RequirePending(item);
            if (decision == SupplementStatus.Approved)
            {
                var changes = SupplementReadModel.Changes(item);
                RequireCurrentPositions(SupplementReadModel.Scope(plan.Proposal, previous), changes);
                var currentTotal = CurrentTotal(plan, previous);
                if (item.TotalAtSend != currentTotal)
                {
                    throw new WorkPlanConflictException("The agreement changed after this supplement was sent.");
                }

                var released = await ReleasePlannedAllocationsAsync(proposalId, changes, token);
                var approvalNumber = previous.Max(candidate => candidate.ApprovalNumber).GetValueOrDefault() + 1;
                item.Close(decision, userId, clock.GetUtcNow(), approvalNumber, released);
            }
            else
            {
                item.Close(decision, userId, clock.GetUtcNow());
            }

            plan.MarkChanged();
            return SupplementReadModel.Client(plan.Proposal.Total,
                previous.Select(candidate => candidate.Id == id ? item : candidate).ToList());
        }, token);
    }

    private async Task SaveDraftAsync(WorkPlan plan, ProposalSupplement item, SupplementDraftRequest request,
        IReadOnlyList<ProposalSupplement> previous, CancellationToken token)
    {
        var reason = request.Reason?.Trim();
        if (string.IsNullOrEmpty(reason) || reason.Length > 2000)
        {
            throw Invalid("reason", "Enter a reason of at most 2,000 characters.");
        }

        if (request.PriceDelta is null || !Regex.IsMatch(request.PriceDelta, @"\A[+-]?[0-9]{1,16}(?:\.[0-9]{1,2})?\z")
            || !decimal.TryParse(request.PriceDelta, NumberStyles.AllowLeadingSign | NumberStyles.AllowDecimalPoint,
                CultureInfo.InvariantCulture, out var delta))
        {
            throw Invalid("priceDelta", "Enter an exact EUR amount with at most two decimal places.");
        }

        if (request.Changes is null || request.Changes.Any(change => change is null))
        {
            throw Invalid("changes", "Provide the positions affected by this supplement.");
        }

        RequireSupportedTotal(CurrentTotal(plan, previous) + delta);
        var scope = SupplementReadModel.Scope(plan.Proposal, previous);
        var changes = await ResolveChangesAsync(scope, request.Changes, token);
        if (delta == 0m && request.WorkingDaysDelta.GetValueOrDefault() == 0 && changes.All(change => change.Action == "Reference"))
        {
            throw Invalid("changes", "Change the scope, price or schedule before saving the supplement.");
        }

        item.SaveDraft(reason, delta, request.WorkingDaysDelta is 0 ? null : request.WorkingDaysDelta,
            JsonSerializer.Serialize(changes), UserId, clock.GetUtcNow());
    }

    private async Task<IReadOnlyList<SupplementChange>> ResolveChangesAsync(
        WorkPlanScope scope, IReadOnlyList<SupplementChangeRequest> requests, CancellationToken token)
    {
        var active = scope.Active.ToDictionary(row => row.Id);
        var selected = new HashSet<Guid>();
        var ids = requests.Where(row => row.Action == "Add" && row.Kind == "Material" && row.ProductId.HasValue)
            .Select(row => row.ProductId!.Value).Distinct().ToArray();
        var products = ids.Length == 0 ? new Dictionary<Guid, Product>() : await db.Products.AsNoTracking()
            .Where(product => ids.Contains(product.Id) && product.Status == ProductStatus.Active)
            .ToDictionaryAsync(product => product.Id, token);

        var changes = new List<SupplementChange>();
        foreach (var row in requests)
        {
            if (row.Action == "Add")
            {
                changes.Add(new SupplementChange("Add", null, AddedPosition(row, products)));
                continue;
            }

            if (row.TargetId is not { } target || !active.TryGetValue(target, out var before) || !selected.Add(target))
            {
                throw Invalid("changes", "Select each affected active position once.");
            }

            var after = row.Action switch
            {
                "Reference" => before,
                "Remove" => null,
                "CorrectQuantity" when before.Kind == "Material" => before with { Quantity = CheckedQuantity(row.Quantity) },
                _ => throw Invalid("changes", "Choose a supported change for the selected position.")
            };
            if (row.Action == "CorrectQuantity" && after == before)
            {
                throw Invalid("changes", "Enter a different quantity for a material correction.");
            }

            changes.Add(new SupplementChange(row.Action, before, after));
        }

        return changes;
    }

    private static SupplementPosition AddedPosition(SupplementChangeRequest row, IReadOnlyDictionary<Guid, Product> products)
    {
        if (row.Kind is not ("Activity" or "Material"))
        {
            throw Invalid("changes", "Select Activity or Material.");
        }

        var id = Guid.NewGuid();
        var quantity = CheckedQuantity(row.Quantity);
        if (row.ProductId is { } productId)
        {
            if (row.Kind != "Material" || !products.TryGetValue(productId, out var product))
            {
                throw Invalid("changes", "Select an active catalog product for the material.");
            }

            return new SupplementPosition(id, row.Kind, product.Title, quantity,
                product.PackageQuantity.HasValue ? "package" : "item",
                null, id, product.Id, product.PackageQuantity, product.PackageUnit?.ToCode());
        }

        var name = row.Name?.Trim();
        var unit = row.Unit?.Trim();
        if (string.IsNullOrEmpty(name) || name.Length > OfferManualItem.MaxNameLength
            || string.IsNullOrEmpty(unit) || unit.Length > OfferManualItem.MaxUnitLength)
        {
            throw Invalid("changes", "Enter a name and unit for each manual position.");
        }

        return new SupplementPosition(id, row.Kind, name, quantity, unit, null,
            row.Kind == "Material" ? id : null, null, null, null);
    }

    private async Task<SupplementReview> BuildSupplementReviewAsync(
        WorkPlan plan, ProposalSupplement item, IReadOnlyList<ProposalSupplement> previous, CancellationToken token)
    {
        var changes = SupplementReadModel.Changes(item);
        RequireCurrentPositions(SupplementReadModel.Scope(plan.Proposal, previous), changes);
        var current = CurrentTotal(plan, previous);
        var proposed = current + item.PriceDelta;
        RequireSupportedTotal(proposed);

        var targets = changes.Where(change => change.Before is not null).Select(change => change.Before!).ToList();
        var activities = targets.Where(row => row.Kind == "Activity").ToDictionary(row => row.Id);
        var activityIds = activities.Keys.ToArray();
        var progress = await Progress.AsNoTracking().Where(row => row.ProposalId == plan.ProposalId
            && activityIds.Contains(row.ActivityRowId)).OrderBy(row => row.ActivityRowId).ToListAsync(token);
        var materials = targets.Where(row => row.MaterialId.HasValue)
            .GroupBy(row => row.MaterialId!.Value).ToDictionary(group => group.Key, group => group.First().Name);
        var purchases = (await ReadListsAsync(plan.ProposalId, token)).SelectMany(list => list.Rows)
            .Where(row => materials.ContainsKey(row.MaterialId)).OrderBy(row => row.Id).ToList();
        var warnings = progress.Select(row =>
                $"{activities[row.ActivityRowId].Name} has saved progress of {row.Percent}%."
                + (string.IsNullOrEmpty(row.Note) ? "" : $" Note: {row.Note}"))
            .Concat(purchases.Select(row =>
                FormattableString.Invariant($"{materials[row.MaterialId]}: {row.Quantity:0.########} {row.Unit} is {row.Status} with {row.RetailerName}.")))
            .ToList();
        var fingerprint = PurchaseComparison.Fingerprint(new
        {
            item.Id, item.Version, Current = current,
            LastApproved = previous.Max(candidate => candidate.ApprovalNumber),
            Progress = progress, Purchases = purchases
        });
        return new SupplementReview(fingerprint, SupplementReadModel.Details(item), SupplementReadModel.Amount(current),
            SupplementReadModel.Amount(proposed), warnings);
    }

    private async Task<string?> ReleasePlannedAllocationsAsync(
        Guid proposalId, IReadOnlyList<SupplementChange> changes, CancellationToken token)
    {
        var affected = changes.Where(change => (change.Before ?? change.After)?.MaterialId.HasValue == true)
            .GroupBy(change => (change.Before ?? change.After)!.MaterialId!.Value)
            .Where(group => group.Sum(change => (change.After?.Quantity ?? 0m) - (change.Before?.Quantity ?? 0m)) != 0m)
            .Select(group => group.Key).ToArray();
        if (affected.Length == 0)
        {
            return null;
        }

        var released = await Lines.Where(row => row.ProposalId == proposalId
            && row.Status == PurchaseStatus.Planned && affected.Contains(row.MaterialId)).ToListAsync(token);
        if (released.Count == 0)
        {
            return null;
        }

        var listIds = released.Select(row => row.ListId).Distinct().ToArray();
        var snapshots = (await ReadListsAsync(proposalId, token)).Where(list => listIds.Contains(list.Id)).ToList();
        var releasedIds = released.Select(row => row.Id).ToHashSet();
        var empty = snapshots.Where(list => !list.HasPlacedOrder && list.Rows.All(row => releasedIds.Contains(row.Id)))
            .Select(list => list.Id).ToArray();
        Lines.RemoveRange(released);
        Lists.RemoveRange(await Lists.Where(list => list.ProposalId == proposalId && empty.Contains(list.Id)).ToListAsync(token));
        return JsonSerializer.Serialize(new ReleasedPurchaseHistory(snapshots, releasedIds.Order().ToArray()));
    }

    private Task<List<ProposalSupplement>> ReadSupplementsAsync(Guid proposalId, CancellationToken token) =>
        Supplements.AsNoTracking().Where(item => item.ProposalId == proposalId)
            .OrderByDescending(item => item.CreatedAt).ThenByDescending(item => item.Id).ToListAsync(token);

    private async Task<ProposalSupplement> FindSupplementAsync(Guid proposalId, Guid id, CancellationToken token) =>
        await Supplements.SingleOrDefaultAsync(item => item.ProposalId == proposalId && item.Id == id, token)
        ?? throw new NotFoundException(nameof(ProposalSupplement), id.ToString());

    private static AdminSupplement AdminDetails(ProposalSupplement item)
    {
        var details = SupplementReadModel.Details(item);
        if (item.ReleasedPurchaseListsJson is not { } json)
        {
            return new AdminSupplement(details, item.Version, []);
        }

        using var snapshot = JsonDocument.Parse(json);
        if (snapshot.RootElement.ValueKind == JsonValueKind.Array)
        {
            return new AdminSupplement(details, item.Version, snapshot.RootElement.Deserialize<PurchaseList[]>()!);
        }

        var history = snapshot.RootElement.Deserialize<ReleasedPurchaseHistory>()!;
        return new AdminSupplement(details, item.Version, history.Lists)
        {
            ReleasedAllocationIds = history.ReleasedAllocationIds
        };
    }

    private sealed record ReleasedPurchaseHistory(IReadOnlyList<PurchaseList> Lists, IReadOnlyList<Guid> ReleasedAllocationIds);

    private static decimal CurrentTotal(WorkPlan plan, IEnumerable<ProposalSupplement> previous) =>
        plan.Proposal.Total + SupplementReadModel.Approved(previous).Sum(item => item.PriceDelta);

    private static void RequireSupportedTotal(decimal total)
    {
        if (total is < 0m or > OfferManualItem.MaximumAmount)
        {
            throw Invalid("priceDelta", "The proposed total is outside the supported EUR range.");
        }
    }

    private static decimal CheckedQuantity(decimal? quantity) =>
        quantity is { } value && value > 0m && value < 100_000_000_000_000_000_000m && decimal.Round(value, 8) == value
            ? value : throw Invalid("changes", "Enter a positive quantity with at most eight decimal places.");

    private static void RequireCurrentPositions(WorkPlanScope scope, IReadOnlyList<SupplementChange> changes)
    {
        var active = scope.Active.ToDictionary(row => row.Id);
        if (changes.Any(change => change.Before is { } before && active.GetValueOrDefault(before.Id) != before))
        {
            throw new WorkPlanConflictException("Affected positions changed. Update the draft using the current Work Plan.");
        }
    }

    private static void RequireDraft(ProposalSupplement item, Guid? version)
    {
        if (item.Status != SupplementStatus.Draft || item.Version != version)
        {
            throw new WorkPlanConflictException("The supplement draft changed. Reload it before trying again.");
        }
    }

    private static void RequirePending(ProposalSupplement item)
    {
        if (item.Status != SupplementStatus.Pending)
        {
            throw new WorkPlanConflictException("This supplement is no longer awaiting a response.");
        }
    }
}
