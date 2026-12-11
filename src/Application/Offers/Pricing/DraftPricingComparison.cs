using System.Text.Json.Serialization;

namespace Application.Offers.Pricing;

/// <summary>Overrides the proposed supplier for one catalogue row.</summary>
public sealed record DraftSupplierChoice(Guid LineId, Guid RetailerId);

/// <summary>Compares catalogue rows and projects the effect of the selected changes.</summary>
public sealed record DraftPricingReviewRequest(
    string Method, IReadOnlyList<DraftSupplierChoice> Choices, IReadOnlyList<Guid>? FractionalMetreObservationIds,
    IReadOnlyList<Guid> ApplyLineIds, string? ComparisonToken);

/// <summary>Applies exactly the checked rows from an unchanged pricing review.</summary>
public sealed record ApplyDraftPricingRequest(DraftPricingReviewRequest Review, string PreviewToken);

/// <summary>Shows a candidate's unit price, estimated purchase cost and commercial value.</summary>
public sealed record DraftPriceOption(
    Guid RetailerId, string RetailerName, Guid ObservationId,
    [property: JsonNumberHandling(JsonNumberHandling.WriteAsString)] decimal UnitPrice,
    string Basis,
    [property: JsonNumberHandling(JsonNumberHandling.WriteAsString)] decimal PurchaseCost,
    [property: JsonNumberHandling(JsonNumberHandling.WriteAsString)] decimal CommercialTotal,
    bool CanSellFractionalMetres)
{
    public string? RequiredPurchaseCost { get; init; }
}

/// <summary>Shows the current selection and the proposed price before a draft is changed.</summary>
public sealed record DraftPricingReviewRow(
    Guid LineId, string Name, decimal Quantity, Guid? CurrentRetailerId, string? CurrentRetailer,
    [property: JsonNumberHandling(JsonNumberHandling.WriteAsString)] decimal? CurrentPrice,
    string? CurrentBasis,
    [property: JsonNumberHandling(JsonNumberHandling.WriteAsString)] decimal? CurrentCommercialTotal,
    IReadOnlyList<DraftPriceOption> Options, DraftPriceOption? Proposed, bool ChangesSelection)
{
    public Guid? CurrentObservationId { get; init; }
    public decimal RequiredQuantity { get; init; }
    public decimal OptionalQuantity { get; init; }
    public string QuantityUnit { get; init; } = "items";
}

/// <summary>Identifies the draft rows a supplier cannot price.</summary>
public sealed record DraftPricingCoverage(Guid RetailerId, string RetailerName, IReadOnlyList<Guid> MissingLineIds)
{
    public string? CompletePurchaseCost { get; init; }
}

/// <summary>Shows the purchase quantity and cost for a supplier's group of resulting price selections.</summary>
public sealed record DraftPurchaseAllocation(
    string Material, string Retailer, IReadOnlyList<Guid> LineIds, decimal Quantity, string Unit,
    [property: JsonNumberHandling(JsonNumberHandling.WriteAsString)] decimal Cost);

/// <summary>Shows proposals and the purchase estimate for the actual resulting basket.</summary>
public sealed record DraftPricingReview(
    string ComparisonToken, string PreviewToken, string Method, bool Complete, bool CanApply,
    [property: JsonNumberHandling(JsonNumberHandling.WriteAsString)] decimal EstimatedPurchaseCost,
    IReadOnlyList<DraftPurchaseAllocation> PurchaseAllocations, IReadOnlyList<Guid> UnestimatedLineIds,
    IReadOnlyList<DraftPricingCoverage> Coverage, IReadOnlyList<DraftPricingReviewRow> Rows);
