using System.Text.Json.Serialization;

namespace Application.WorkPlans;

/// <summary>One proposed change to an activity or material.</summary>
public sealed record SupplementChangeRequest(
    string Action, string Kind, Guid? TargetId, string? Name,
    [property: JsonNumberHandling(JsonNumberHandling.AllowReadingFromString)] decimal? Quantity,
    string? Unit, Guid? ProductId);

/// <summary>Inputs for a supplement draft.</summary>
public sealed record SupplementDraftRequest(
    Guid? Version, string Reason, string PriceDelta, int? WorkingDaysDelta, IReadOnlyList<SupplementChangeRequest> Changes);

/// <summary>A version of an active scope position.</summary>
public sealed record SupplementPosition(
    Guid Id, string Kind, string Name,
    [property: JsonNumberHandling(JsonNumberHandling.WriteAsString | JsonNumberHandling.AllowReadingFromString)] decimal Quantity,
    string Unit, string? Section, Guid? MaterialId, Guid? ProductId,
    [property: JsonNumberHandling(JsonNumberHandling.WriteAsString | JsonNumberHandling.AllowReadingFromString)] decimal? PackageSize,
    string? PackageUnit);

/// <summary>The before and after scope accepted as part of a supplement.</summary>
public sealed record SupplementChange(string Action, SupplementPosition? Before, SupplementPosition? After);

/// <summary>A supplement and its immutable terms after sending.</summary>
public sealed record SupplementDetails(
    Guid Id, string Status, string Reason, string PriceDelta, int? WorkingDaysDelta,
    IReadOnlyList<SupplementChange> Changes, string? TotalAtSend, string? ProposedTotal,
    DateTimeOffset CreatedAt, DateTimeOffset? SentAt, DateTimeOffset? ClosedAt);

/// <summary>The administrator's view of a supplement, with its purchase history.</summary>
public sealed record AdminSupplement(
    SupplementDetails Details, Guid Version, IReadOnlyList<PurchaseList> ReleasedPurchaseLists)
{
    public IReadOnlyList<Guid>? ReleasedAllocationIds { get; init; }
}

/// <summary>The adjustment and current operational effects reviewed before sending.</summary>
public sealed record SupplementReview(
    string ReviewToken, SupplementDetails Details, string CurrentTotal, string ProposedTotal,
    IReadOnlyList<string> Warnings);

/// <summary>The administrator's confirmation of a reviewed draft.</summary>
public sealed record SendSupplementRequest(string ReviewToken);

/// <summary>The client's decision on an immutable supplement.</summary>
public sealed record DecideSupplementRequest(string Decision);

/// <summary>The agreement and sent supplement history visible to the Proposal recipient.</summary>
public sealed record ClientAgreement(AgreementTotals Totals, IReadOnlyList<SupplementDetails> Supplements);

/// <summary>The current agreement for an accepted revision.</summary>
public sealed record AgreementTotals(
    string OriginalAgreedTotal, string CurrentAgreedTotal, string ApprovedPriceDelta, long WorkingDaysDelta);

public interface ISupplementService
{
    Task<IReadOnlyList<AdminSupplement>> ListSupplementsAsync(Guid siteId, Guid proposalId, CancellationToken token);
    Task<AdminSupplement> GetSupplementAsync(Guid siteId, Guid proposalId, Guid id, CancellationToken token);
    Task<AdminSupplement> CreateSupplementAsync(Guid siteId, Guid proposalId, SupplementDraftRequest request, CancellationToken token);
    Task<AdminSupplement> SaveSupplementAsync(Guid siteId, Guid proposalId, Guid id, SupplementDraftRequest request, CancellationToken token);
    Task DeleteSupplementAsync(Guid siteId, Guid proposalId, Guid id, Guid version, CancellationToken token);
    Task<SupplementReview> ReviewSupplementAsync(Guid siteId, Guid proposalId, Guid id, CancellationToken token);
    Task<AdminSupplement> SendSupplementAsync(Guid siteId, Guid proposalId, Guid id, SendSupplementRequest request, CancellationToken token);
    Task<AdminSupplement> WithdrawSupplementAsync(Guid siteId, Guid proposalId, Guid id, CancellationToken token);
    Task<ClientAgreement> DecideSupplementAsync(Guid siteId, Guid proposalId, Guid id, DecideSupplementRequest request, CancellationToken token);
}
