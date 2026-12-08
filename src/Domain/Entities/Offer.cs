using Ardalis.GuardClauses;
using Domain.SeedWork;
using Domain.SeedWork.Enums;

namespace Domain.Entities;

public sealed class Offer : BaseAuditableEntity, IHasNumberId, IAgregateRoot
{
    public const int MaxTitleLength = 200;
    public const int MaxNotesLength = 2000;
    public const decimal MaximumDiscountPercentage = 100m;

    private Offer()
    {
    }

    private readonly List<OfferActivity> _activities = [];
    private readonly List<OfferProductLine> _productLines = [];
    private readonly List<OfferManualItem> _manualItems = [];
    private readonly List<OfferRetailerComparison> _retailerComparisons = [];

    public Guid? RevisionProposalId { get; private set; }
    public int NumberId { get; private set; }
    public Guid SiteId { get; private set; }
    public Site Site { get; private set; } = null!;
    public string? Title { get; private set; }
    public string? Notes { get; private set; }
    public OfferStatus Status { get; private set; }
    public decimal ActivityDiscountPercentage { get; private set; }
    public decimal ProductDiscountPercentage { get; private set; }
    public DateTimeOffset? FinalizedAt { get; private set; }
    public string? FinalizedBy { get; private set; }
    public byte[] RowVersion { get; private set; } = [];
    public IReadOnlyCollection<OfferActivity> Activities => _activities;
    public IReadOnlyCollection<OfferProductLine> ProductLines => _productLines;
    public IReadOnlyCollection<OfferManualItem> ManualItems => _manualItems;
    public bool HasActivity => _activities.Count > 0
        || _manualItems.Any(item => item.Kind == OfferManualItemKind.Activity);
    public IReadOnlyCollection<OfferRetailerComparison> RetailerComparisons =>
        _retailerComparisons;

    public static Offer Create(Site site)
    {
        var normalizedSite = Guard.Against.Null(site);

        return new Offer
        {
            Id = Guid.NewGuid(),
            SiteId = normalizedSite.Id,
            Site = normalizedSite,
            Status = OfferStatus.Draft
        };
    }

    public Offer CreateRevisionCopy(Guid revisionProposalId, IReadOnlyDictionary<Guid, int> productOrder)
    {
        if (!FinalizedAt.HasValue)
        {
            throw new InvalidOperationException("A revision copy requires a previously finalized Offer.");
        }

        var copy = Create(Site);
        copy.RevisionProposalId = revisionProposalId;
        copy.Title = Title;
        copy.Notes = Notes;
        copy.ActivityDiscountPercentage = ActivityDiscountPercentage;
        copy.ProductDiscountPercentage = ProductDiscountPercentage;
        foreach (var activity in _activities)
        {
            copy._activities.Add(activity.CopyTo(copy, productOrder));
        }

        foreach (var item in _manualItems)
        {
            copy._manualItems.Add(item.CopyTo(copy));
        }

        foreach (var comparison in _retailerComparisons)
        {
            copy._retailerComparisons.Add(comparison.CopyTo(copy));
        }

        return copy;
    }

    public void UpdateMetadata(string? title, string? notes)
    {
        EnsureDraft();
        Title = NormalizeOptional(title, MaxTitleLength, nameof(title));
        Notes = NormalizeOptional(notes, MaxNotesLength, nameof(notes), collapseWhitespace: false);
    }

    public bool Archive()
    {
        if (Status == OfferStatus.Archived)
        {
            return false;
        }

        Status = OfferStatus.Archived;
        return true;
    }

    public void Finalize(DateTimeOffset finalizedAt, string finalizedBy)
    {
        EnsureDraft();
        ArgumentException.ThrowIfNullOrWhiteSpace(finalizedBy);
        if (finalizedAt.Offset != TimeSpan.Zero)
        {
            throw new ArgumentException("Finalization time must be UTC.", nameof(finalizedAt));
        }

        Status = OfferStatus.Finalized;
        FinalizedAt = finalizedAt;
        FinalizedBy = finalizedBy;
    }

    public void AddActivity(OfferActivity activity)
    {
        EnsureDraft();
        Guard.Against.Null(activity);
        if (activity.OfferId != Id)
        {
            throw new InvalidOperationException("The activity snapshot belongs to another offer.");
        }

        if (_activities.Any(current => current.SourceActivityId == activity.SourceActivityId))
        {
            throw new InvalidOperationException("The activity is already included in this offer.");
        }

        _activities.Add(activity);
    }

    public OfferManualItem AddManualItem(
        OfferManualItemKind kind, string name, decimal quantity, string unit, decimal unitPrice)
    {
        EnsureDraft();
        var sortOrder = _manualItems.Count == 0 ? 0 : _manualItems.Max(item => item.SortOrder) + 1;
        var item = OfferManualItem.Create(this, sortOrder, kind, name, quantity, unit, unitPrice);
        _manualItems.Add(item);
        return item;
    }

    public void UpdateManualItem(
        OfferManualItem item,
        OfferManualItemKind kind,
        string name,
        decimal quantity,
        string unit,
        decimal unitPrice)
    {
        EnsureDraft();
        if (!_manualItems.Contains(item))
        {
            throw new InvalidOperationException("The manual item does not belong to this offer.");
        }

        item.Update(kind, name, quantity, unit, unitPrice);
    }

    public void RemoveManualItem(OfferManualItem item)
    {
        EnsureDraft();
        if (!_manualItems.Remove(item))
        {
            throw new InvalidOperationException("The manual item does not belong to this offer.");
        }
    }

    public void RemoveActivity(OfferActivity activity)
    {
        EnsureDraft();
        Guard.Against.Null(activity);
        if (!_activities.Remove(activity))
        {
            throw new InvalidOperationException("The activity snapshot does not belong to this offer.");
        }
    }

    public void UpdateActivityMeasurements(
        OfferActivity activity,
        IReadOnlyDictionary<Guid, decimal> measurements)
    {
        EnsureDraft();
        Guard.Against.Null(activity);
        Guard.Against.Null(measurements);
        if (!_activities.Contains(activity))
        {
            throw new InvalidOperationException("The activity snapshot does not belong to this offer.");
        }

        foreach (var section in activity.Sections)
        {
            if (!measurements.TryGetValue(section.Id, out var requestedMeasurement))
            {
                throw new InvalidOperationException(
                    "Every activity section requires a requested measurement.");
            }

            section.UpdateRequestedMeasurement(requestedMeasurement);
        }
    }

    public void UpdateActivitySectionPricing(
        OfferActivity activity,
        IReadOnlyDictionary<Guid, (ActivityPricingMode? PricingMode, decimal? PriceAmount)> pricing)
    {
        EnsureDraft();
        Guard.Against.Null(activity);
        Guard.Against.Null(pricing);
        if (!_activities.Contains(activity))
        {
            throw new InvalidOperationException("The activity snapshot does not belong to this offer.");
        }

        if (pricing.Count != activity.Sections.Count
            || activity.Sections.Any(section => !pricing.ContainsKey(section.Id)))
        {
            throw new InvalidOperationException(
                "Every activity section requires exactly one pricing entry.");
        }

        foreach (var section in activity.Sections)
        {
            var value = pricing[section.Id];
            section.UpdatePricing(value.PricingMode, value.PriceAmount);
        }
    }

    public void UpdateDiscounts(
        decimal activityDiscountPercentage,
        decimal productDiscountPercentage)
    {
        EnsureDraft();
        ActivityDiscountPercentage = ValidateDiscount(
            activityDiscountPercentage,
            nameof(activityDiscountPercentage));
        ProductDiscountPercentage = ValidateDiscount(
            productDiscountPercentage,
            nameof(productDiscountPercentage));
    }

    public void AddProductLine(OfferProductLine productLine)
    {
        EnsureDraft();
        Guard.Against.Null(productLine);
        if (productLine.OfferId != Id)
        {
            throw new InvalidOperationException("The product line belongs to another offer.");
        }

        if (_productLines.Any(current =>
                current.OfferProductRequirementId == productLine.OfferProductRequirementId))
        {
            throw new InvalidOperationException("The requirement already has an offer product line.");
        }

        _productLines.Add(productLine);
    }

    public void RemoveProductLine(OfferProductLine productLine)
    {
        EnsureDraft();
        Guard.Against.Null(productLine);
        if (!_productLines.Remove(productLine))
        {
            throw new InvalidOperationException("The product line does not belong to this offer.");
        }
    }

    public OfferRetailerComparison AddRetailer(Retailer retailer)
    {
        EnsureDraft();
        ArgumentNullException.ThrowIfNull(retailer);
        if (_retailerComparisons.Any(item => item.RetailerId == retailer.Id))
        {
            throw new InvalidOperationException("The retailer is already compared by this offer.");
        }

        var comparison = OfferRetailerComparison.Create(this, retailer);
        _retailerComparisons.Add(comparison);
        return comparison;
    }

    public void RemoveRetailer(OfferRetailerComparison comparison)
    {
        EnsureDraft();
        ArgumentNullException.ThrowIfNull(comparison);
        if (_productLines.Any(line => line.PriceSelection?.RetailerId == comparison.RetailerId))
        {
            throw new InvalidOperationException(
                "Clear selected prices for this retailer before removing it.");
        }

        if (!_retailerComparisons.Remove(comparison))
        {
            throw new InvalidOperationException("The retailer is not compared by this offer.");
        }
    }

    public void SelectProductPrice(
        OfferProductLine productLine,
        OfferRetailerComparison comparison,
        RetailerListing listing,
        RetailerPriceObservation observation,
        DateTimeOffset selectedAt,
        string selectedBy)
    {
        EnsureDraft();
        ArgumentNullException.ThrowIfNull(productLine);
        ArgumentNullException.ThrowIfNull(comparison);
        ArgumentNullException.ThrowIfNull(listing);
        ArgumentNullException.ThrowIfNull(observation);
        if (!_productLines.Contains(productLine)
            || !_retailerComparisons.Contains(comparison)
            || listing.ProductId != productLine.ProductId
            || listing.RetailerId != comparison.RetailerId
            || observation.RetailerListingId != listing.Id)
        {
            throw new InvalidOperationException(
                "The selected price does not belong to this offer product and retailer.");
        }

        productLine.SelectPrice(
            comparison,
            listing,
            observation,
            selectedAt,
            selectedBy);
    }

    public void ClearProductPrice(OfferProductLine productLine)
    {
        EnsureDraft();
        ArgumentNullException.ThrowIfNull(productLine);
        if (!_productLines.Contains(productLine))
        {
            throw new InvalidOperationException("The product line does not belong to this offer.");
        }

        productLine.ClearPriceSelection();
    }

    public void EnsureDraft()
    {
        if (Status != OfferStatus.Draft)
        {
            throw new InvalidOperationException("Only draft offers can be edited.");
        }
    }

    private static string? NormalizeOptional(
        string? value,
        int maxLength,
        string parameterName,
        bool collapseWhitespace = true)
    {
        if (string.IsNullOrWhiteSpace(value))
        {
            return null;
        }

        var normalized = collapseWhitespace
            ? string.Join(" ", value.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries))
            : value.Trim();
        if (normalized.Length > maxLength)
        {
            throw new ArgumentOutOfRangeException(
                parameterName,
                normalized.Length,
                $"The value must be at most {maxLength} characters.");
        }

        return normalized;
    }

    private static decimal ValidateDiscount(decimal value, string parameterName)
    {
        if (value < 0m || value > MaximumDiscountPercentage)
        {
            throw new ArgumentOutOfRangeException(
                parameterName,
                value,
                "A discount percentage must be from 0 through 100.");
        }

        if (decimal.Round(value, 2) != value)
        {
            throw new ArgumentException(
                "A discount percentage cannot have more than two decimal places.",
                parameterName);
        }

        return value;
    }
}
