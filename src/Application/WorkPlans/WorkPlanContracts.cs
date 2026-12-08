using System.Text.Json.Serialization;

namespace Application.WorkPlans;

/// <summary>Identifies one accepted Proposal and its execution status.</summary>
public sealed record WorkPlanSummary(
    Guid SiteId, string SiteName, Guid ProposalId, int Number, int Revision,
    string? AgreedTotal, string Currency, string Status, bool Initialized)
{
    public AgreementTotals? Agreement { get; init; }
}

/// <summary>Reports measured work and the progress recorded against it.</summary>
public sealed record WorkActivity(
    Guid Id, string Name, string? Section, decimal Quantity, string Unit,
    int Percent, string? Note, DateTimeOffset? UpdatedAt)
{
    public Guid? AddedBySupplementId { get; init; }
    public Guid? RemovedBySupplementId { get; init; }
    public bool PendingRemoval { get; init; }
}

/// <summary>Lists the snapshot lines contributing to a purchase requirement.</summary>
public sealed record WorkMaterial(
    Guid Id, IReadOnlyList<Guid> SourceIds, Guid? ProductId, string Name,
    decimal Quantity, decimal? PackageSize, string? PackageUnit, string Unit)
{
    public decimal RequiredQuantity { get; init; }
    public string ComparableUnit => PackageUnit ?? Unit;
    public decimal CommittedQuantity { get; init; }
    public bool RequiresUnitReview { get; init; }
    public bool PendingRemoval { get; init; }
    public decimal RemainingQuantity => RequiresUnitReview ? 0m : Math.Max(0m, RequiredQuantity - CommittedQuantity);
    public decimal SurplusQuantity => Math.Max(0m, CommittedQuantity - RequiredQuantity);
}

/// <summary>Represents one allocation in a persisted purchase list.</summary>
public sealed record PurchaseRow(
    Guid MaterialId, Guid ListId, Guid RetailerId, string RetailerName, string Unit,
    decimal? PackageSize, string? PackageUnit, bool WholeUnits, decimal Quantity,
    [property: JsonNumberHandling(JsonNumberHandling.WriteAsString | JsonNumberHandling.AllowReadingFromString)] decimal UnitPrice,
    [property: JsonNumberHandling(JsonNumberHandling.WriteAsString | JsonNumberHandling.AllowReadingFromString)] decimal MaterialCost,
    decimal VerifiedQuantity, Guid? ObservationId,
    string Status, DateTimeOffset? OrderedAt, DateTimeOffset? DeliveredAt)
{
    public Guid Id { get; init; }
    public DateTimeOffset? VerifiedAt { get; init; }
    public string? VerifiedBy { get; init; }
    public IReadOnlyList<Guid> AffectedBySupplementIds { get; init; } = [];
    public bool PendingRemoval { get; init; }
}

/// <summary>Represents a supplier list and its own delivery cost.</summary>
public sealed record PurchaseList(
    Guid Id, Guid RetailerId, string RetailerName,
    [property: JsonNumberHandling(JsonNumberHandling.WriteAsString | JsonNumberHandling.AllowReadingFromString)] decimal? DeliveryCost,
    DateTimeOffset CreatedAt, bool HasPlacedOrder, IReadOnlyList<PurchaseRow> Rows);

/// <summary>Reports the role-appropriate Work Plan view.</summary>
public sealed record WorkPlanDetails(
    WorkPlanSummary Summary, Guid Version, string? AssigneeId, string? AssigneeName,
    DateTimeOffset? StartedAt, string? StartedBy, bool CanStart, bool CanUpdateProgress,
    IReadOnlyList<WorkActivity> Activities, IReadOnlyList<WorkMaterial>? Materials,
    IReadOnlyList<PurchaseList>? Lists)
{
    public IReadOnlyList<WorkActivity> RemovedActivities { get; init; } = [];
    public IReadOnlyList<SupplementPosition>? SupplementTargets { get; init; }
    public PurchaseProjection? PurchaseTotals { get; init; }
}

/// <summary>Provides the scope and stable identity of a supplier selling unit.</summary>
public sealed record PurchaseUnit(string Code, decimal? PackageSize, string? PackageUnit, bool Whole);

/// <summary>Records a manual quote or verifies stock for a specific supplier and selling unit.</summary>
public sealed record PurchaseEvidence(
    Guid MaterialId, Guid RetailerId, PurchaseUnit Unit,
    [property: JsonNumberHandling(JsonNumberHandling.AllowReadingFromString)] decimal? QuotePrice,
    decimal? VerifiedQuantity);

/// <summary>Selects a supplier and selling unit for one material.</summary>
public sealed record PurchaseChoice(Guid MaterialId, Guid RetailerId, PurchaseUnit Unit);

/// <summary>Records the known or unknown delivery cost for an upcoming supplier list.</summary>
public sealed record PurchaseDelivery(
    Guid RetailerId, Guid? ListId,
    [property: JsonNumberHandling(JsonNumberHandling.AllowReadingFromString)] decimal? Amount);

/// <summary>Requests a purchase comparison and identifies the explicit changes to review.</summary>
public sealed record PurchasePreviewRequest(
    Guid Version, string Method, IReadOnlyList<PurchaseEvidence> Evidence,
    IReadOnlyList<PurchaseChoice> Choices, IReadOnlyList<PurchaseDelivery> Delivery,
    IReadOnlyList<Guid> ApplyMaterialIds, IReadOnlyList<Guid> RemoveMaterialIds);

/// <summary>Confirms exactly the purchase changes in a reviewed projection.</summary>
public sealed record ConfirmPurchaseRequest(PurchasePreviewRequest Review, string PreviewToken);

/// <summary>Describes a comparable supplier quote and its stock status.</summary>
public sealed record PurchaseOption(
    Guid MaterialId, Guid RetailerId, string RetailerName, PurchaseUnit Unit,
    Guid? ObservationId, decimal Quantity, decimal AgreedQuantity, string AgreedUnit,
    [property: JsonNumberHandling(JsonNumberHandling.WriteAsString)] decimal UnitPrice,
    [property: JsonNumberHandling(JsonNumberHandling.WriteAsString)] decimal MaterialCost,
    decimal? VerifiedQuantity, string Availability);

/// <summary>Shows options and the proposed action for one purchase requirement.</summary>
public sealed record PurchaseReviewRow(
    Guid MaterialId, IReadOnlyList<PurchaseOption> Options, PurchaseOption? Proposed,
    PurchaseRow? Current, string Action);

/// <summary>Identifies incomplete coverage for a supplier.</summary>
public sealed record PurchaseCoverage(
    Guid RetailerId, string RetailerName, IReadOnlyList<Guid> MissingPrice,
    IReadOnlyList<Guid> UnconfirmedAvailability, IReadOnlyList<Guid> InsufficientAvailability);

/// <summary>Shows purchasing totals after applying the explicitly reviewed changes.</summary>
public sealed record PurchaseProjection(
    [property: JsonNumberHandling(JsonNumberHandling.WriteAsString)] decimal MaterialCost,
    [property: JsonNumberHandling(JsonNumberHandling.WriteAsString)] decimal KnownDelivery,
    int UnknownDeliveryCount, int UpcomingOrders)
{
    [JsonNumberHandling(JsonNumberHandling.WriteAsString)]
    public decimal KnownUpcomingDelivery { get; init; }
    public int UnknownUpcomingDeliveryCount { get; init; }
}

/// <summary>Shows the proposed allocation, coverage and exact changes before confirmation.</summary>
public sealed record PurchasePreview(
    string PreviewToken, bool CanConfirm, Guid? CompleteRetailerId, Guid? IndicativeRetailerId,
    IReadOnlyList<PurchaseCoverage> Coverage, IReadOnlyList<PurchaseReviewRow> Rows,
    IReadOnlyList<PurchaseList> Before, IReadOnlyList<PurchaseList> After,
    PurchaseProjection BeforeTotals, PurchaseProjection AfterTotals);

/// <summary>Assigns an administrator or a Worker with Site access.</summary>
public sealed record AssignWorkRequest(Guid Version, string AssigneeId);

/// <summary>Identifies the Work Plan version reviewed before starting.</summary>
public sealed record StartWorkRequest(Guid Version);

/// <summary>Updates progress of one activity row.</summary>
public sealed record UpdateWorkProgressRequest(
    int ExpectedPercent, string? ExpectedNote, DateTimeOffset? ExpectedUpdatedAt, int Percent, string? Note);

/// <summary>Advances a purchase row to Ordered or Delivered.</summary>
public sealed record UpdatePurchaseStatusRequest(Guid Version, string Status);

public interface IWorkPlanService
{
    Task<IReadOnlyList<WorkPlanSummary>> ListAsync(Guid? siteId, CancellationToken token);
    Task<WorkPlanDetails> GetAsync(Guid siteId, Guid proposalId, CancellationToken token);
    Task<bool> OpenAsync(Guid siteId, Guid proposalId, CancellationToken token);
    Task AssignAsync(Guid siteId, Guid proposalId, AssignWorkRequest request, CancellationToken token);
    Task StartAsync(Guid siteId, Guid proposalId, StartWorkRequest request, CancellationToken token);
    Task ProgressAsync(Guid siteId, Guid proposalId, Guid rowId, UpdateWorkProgressRequest request, CancellationToken token);
    Task<PurchasePreview> PreviewAsync(Guid siteId, Guid proposalId, PurchasePreviewRequest request, CancellationToken token);
    Task ConfirmAsync(Guid siteId, Guid proposalId, ConfirmPurchaseRequest request, CancellationToken token);
    Task AdvanceAsync(Guid siteId, Guid proposalId, Guid materialId, UpdatePurchaseStatusRequest request, CancellationToken token);
    Task AdvanceAllocationAsync(Guid siteId, Guid proposalId, Guid allocationId, UpdatePurchaseStatusRequest request, CancellationToken token);
}

public sealed class WorkPlanConflictException(string message, Exception? inner = null) : Exception(message, inner);
