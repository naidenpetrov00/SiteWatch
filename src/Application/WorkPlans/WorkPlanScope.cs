using Domain.Entities;
using Domain.SeedWork.Enums;

namespace Application.WorkPlans;

public sealed class WorkPlanScope
{
    private readonly Dictionary<Guid, SupplementPosition> active;
    private readonly Dictionary<Guid, Guid> additions = [];
    private readonly List<(SupplementPosition Position, Guid SupplementId)> removedActivities = [];
    private readonly Dictionary<Guid, SupplementPosition> materials = [];
    private readonly Dictionary<Guid, List<Guid>> materialChanges = [];

    public WorkPlanScope(Proposal proposal, IEnumerable<(Guid SupplementId, SupplementChange Change)> approvedChanges)
    {
        active = BasePositions(proposal).ToDictionary(row => row.Id);
        foreach (var row in active.Values.Where(row => row.MaterialId.HasValue))
        {
            materials.TryAdd(row.MaterialId!.Value, row);
        }

        foreach (var (supplementId, change) in approvedChanges)
        {
            if (change.Action != "Reference")
            {
                Apply(supplementId, change);
            }
        }
    }

    public IReadOnlyCollection<SupplementPosition> Active => active.Values;

    public bool HasActiveActivities => active.Values.Any(row => row.Kind == "Activity");

    public bool IsRemovedActivity(Guid id) => removedActivities.Any(row => row.Position.Id == id);

    public IReadOnlyList<WorkActivity> Activities(
        IReadOnlyDictionary<Guid, WorkPlanProgress> progress, IReadOnlySet<Guid> pendingRemovals) =>
        active.Values.Where(row => row.Kind == "Activity").Select(row => Activity(row, progress) with
        {
            AddedBySupplementId = additions.TryGetValue(row.Id, out var addedBy) ? addedBy : null,
            PendingRemoval = pendingRemovals.Contains(row.Id)
        }).ToList();

    public IReadOnlyList<WorkActivity> RemovedActivities(IReadOnlyDictionary<Guid, WorkPlanProgress> progress) =>
        removedActivities.Select(row => Activity(row.Position, progress) with
        {
            AddedBySupplementId = additions.TryGetValue(row.Position.Id, out var addedBy) ? addedBy : null,
            RemovedBySupplementId = row.SupplementId
        }).ToList();

    public IReadOnlyList<WorkMaterial> Materials()
    {
        var sources = active.Values.Where(row => row.MaterialId.HasValue).ToLookup(row => row.MaterialId!.Value);
        return materials.Select(group =>
        {
            var row = group.Value;
            var lines = sources[group.Key];
            return new WorkMaterial(group.Key, lines.Select(line => line.Id).ToArray(), row.ProductId,
                row.Name, lines.Sum(line => line.Quantity), row.PackageSize, row.PackageUnit, row.Unit);
        }).ToList();
    }

    public IReadOnlyList<Guid> MaterialChanges(Guid id) =>
        materialChanges.TryGetValue(id, out var changes) ? changes : [];

    private void Apply(Guid supplementId, SupplementChange change)
    {
        if (change.Before is { } before && change.After is null)
        {
            active.Remove(before.Id);
            if (before.Kind == "Activity")
            {
                removedActivities.Add((before, supplementId));
            }
        }

        if (change.After is { } after)
        {
            active[after.Id] = after;
            if (change.Before is null)
            {
                additions.Add(after.Id, supplementId);
            }
        }

        if ((change.Before ?? change.After)?.MaterialId is { } materialId)
        {
            materials.TryAdd(materialId, (change.Before ?? change.After)!);
            if (!materialChanges.TryGetValue(materialId, out var changes))
            {
                changes = [];
                materialChanges.Add(materialId, changes);
            }

            if (changes.Count == 0 || changes[^1] != supplementId)
            {
                changes.Add(supplementId);
            }
        }
    }

    private static WorkActivity Activity(
        SupplementPosition row, IReadOnlyDictionary<Guid, WorkPlanProgress> progress)
    {
        var record = progress.GetValueOrDefault(row.Id);
        return new WorkActivity(row.Id, row.Name, row.Section, row.Quantity, row.Unit,
            record?.Percent ?? 0, record?.Note, record?.UpdatedAt);
    }

    private static IEnumerable<SupplementPosition> BasePositions(Proposal proposal)
    {
        foreach (var activity in proposal.Activities.OrderBy(row => row.SortOrder).ThenBy(row => row.Id))
        {
            foreach (var section in activity.Sections.OrderBy(row => row.SortOrder).ThenBy(row => row.Id))
            {
                yield return new SupplementPosition(section.Id, "Activity", activity.Name,
                    section.RequestedMeasurement, section.MeasurementUnit.ToCode(), section.Name, null, null, null, null);
            }
        }

        foreach (var group in proposal.ProductLines
            .Where(line => line.RequiredQuantity > 0 || (line.OptionalQuantity > 0 && line.OptionalTotal.HasValue))
            .OrderBy(line => line.SortOrder).ThenBy(line => line.Id)
            .GroupBy(line => (line.ProductId, line.PackageQuantity, Unit: line.PackageUnit?.ToCode())))
        {
            var needId = group.First().Id;
            var unit = group.Key.PackageQuantity.HasValue ? "package" : "item";
            foreach (var line in group)
            {
                yield return new SupplementPosition(line.Id, "Material", line.Title,
                    line.RequiredQuantity + (line.OptionalTotal.HasValue ? line.OptionalQuantity : 0m), unit,
                    null, needId, line.ProductId, group.Key.PackageQuantity, group.Key.Unit);
            }
        }

        foreach (var row in proposal.ManualItems.OrderBy(row => row.SortOrder).ThenBy(row => row.Id))
        {
            var activity = row.Kind == OfferManualItemKind.Activity;
            yield return new SupplementPosition(row.Id, activity ? "Activity" : "Material", row.Name,
                row.Quantity, row.Unit, null, activity ? null : row.Id, null, null, null);
        }
    }
}
