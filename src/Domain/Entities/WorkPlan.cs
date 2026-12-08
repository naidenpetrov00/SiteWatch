namespace Domain.Entities;

public sealed class WorkPlan
{
    private WorkPlan()
    {
    }

    public Guid ProposalId { get; private set; }
    public Proposal Proposal { get; private set; } = null!;
    public string? AssigneeId { get; private set; }
    public DateTimeOffset? StartedAt { get; private set; }
    public string? StartedBy { get; private set; }
    public Guid Version { get; private set; }

    public static WorkPlan Create(Proposal proposal)
    {
        if (proposal.Status != SeedWork.Enums.ProposalStatus.Accepted)
        {
            throw new InvalidOperationException("The Proposal must be accepted before opening its Work Plan.");
        }

        return new WorkPlan { ProposalId = proposal.Id, Version = Guid.NewGuid() };
    }

    public void Assign(string assigneeId)
    {
        AssigneeId = assigneeId;
        MarkChanged();
    }

    public void Start(string userId, DateTimeOffset now)
    {
        if (userId != AssigneeId)
        {
            throw new InvalidOperationException("Only the assignee can start work.");
        }

        if (StartedAt is null)
        {
            StartedAt = now;
            StartedBy = userId;
            MarkChanged();
        }
    }

    public void MarkChanged() => Version = Guid.NewGuid();
}

public sealed class WorkPlanProgress
{
    private WorkPlanProgress()
    {
    }

    public Guid ProposalId { get; private set; }
    public Guid ActivityRowId { get; private set; }
    public int Percent { get; private set; }
    public string? Note { get; private set; }
    public DateTimeOffset UpdatedAt { get; private set; }
    public string UpdatedBy { get; private set; } = string.Empty;

    public static WorkPlanProgress Create(Guid proposalId, Guid rowId) =>
        new() { ProposalId = proposalId, ActivityRowId = rowId };

    public void Update(int percent, string? note, string userId, DateTimeOffset now)
    {
        Percent = percent;
        Note = note;
        UpdatedBy = userId;
        UpdatedAt = now;
    }
}

public enum PurchaseStatus
{
    Planned,
    Ordered,
    Delivered
}

public sealed class WorkPurchaseList
{
    private WorkPurchaseList()
    {
    }

    public Guid Id { get; private set; }
    public Guid ProposalId { get; private set; }
    public Guid RetailerId { get; private set; }
    public string RetailerName { get; private set; } = string.Empty;
    public decimal? DeliveryCost { get; private set; }
    public DateTimeOffset CreatedAt { get; private set; }
    public bool HasPlacedOrder { get; private set; }

    public static WorkPurchaseList Create(
        Guid proposalId, Guid retailerId, string retailerName, DateTimeOffset now) =>
        new()
        {
            Id = Guid.NewGuid(),
            ProposalId = proposalId,
            RetailerId = retailerId,
            RetailerName = retailerName,
            CreatedAt = now
        };

    public void SetDelivery(decimal? delivery)
    {
        if (HasPlacedOrder)
        {
            throw new InvalidOperationException("Delivery is fixed once a row is ordered.");
        }

        DeliveryCost = delivery;
    }

    public void MarkPlaced() => HasPlacedOrder = true;
}

public sealed class WorkPurchaseLine
{
    private WorkPurchaseLine()
    {
    }

    public Guid Id { get; private set; }
    public Guid ProposalId { get; private set; }
    public Guid MaterialId { get; private set; }
    public Guid ListId { get; private set; }
    public string Unit { get; private set; } = string.Empty;
    public decimal? PackageSize { get; private set; }
    public string? PackageUnit { get; private set; }
    public bool WholeUnits { get; private set; }
    public decimal Quantity { get; private set; }
    public decimal UnitPrice { get; private set; }
    public decimal MaterialCost { get; private set; }
    public decimal VerifiedQuantity { get; private set; }
    public DateTimeOffset VerifiedAt { get; private set; }
    public string VerifiedBy { get; private set; } = string.Empty;
    public Guid? ObservationId { get; private set; }
    public PurchaseStatus Status { get; private set; }
    public DateTimeOffset? OrderedAt { get; private set; }
    public DateTimeOffset? DeliveredAt { get; private set; }

    public static WorkPurchaseLine Create(Guid proposalId, Guid materialId) =>
        new() { Id = Guid.NewGuid(), ProposalId = proposalId, MaterialId = materialId };

    public void Plan(
        Guid listId, string unit, decimal? packageSize, string? packageUnit, bool wholeUnits,
        decimal quantity, decimal unitPrice, decimal materialCost, decimal verifiedQuantity,
        Guid? observationId, string userId, DateTimeOffset now)
    {
        if (Status != PurchaseStatus.Planned)
        {
            throw new InvalidOperationException("Only planned purchase rows can be changed.");
        }

        ListId = listId;
        Unit = unit;
        PackageSize = packageSize;
        PackageUnit = packageUnit;
        WholeUnits = wholeUnits;
        Quantity = quantity;
        UnitPrice = unitPrice;
        MaterialCost = materialCost;
        VerifiedQuantity = verifiedQuantity;
        ObservationId = observationId;
        VerifiedAt = now;
        VerifiedBy = userId;
    }

    public void Advance(PurchaseStatus next, DateTimeOffset now)
    {
        if (Status == PurchaseStatus.Planned && next == PurchaseStatus.Ordered)
        {
            OrderedAt = now;
        }
        else if (Status == PurchaseStatus.Ordered && next == PurchaseStatus.Delivered)
        {
            DeliveredAt = now;
        }
        else
        {
            throw new InvalidOperationException("Purchase rows move from Planned to Ordered to Delivered.");
        }

        Status = next;
    }
}
