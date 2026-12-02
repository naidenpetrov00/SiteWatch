using Domain.SeedWork;
using Domain.SeedWork.Enums;

namespace Domain.Entities;

public sealed class OfferManualItem : BaseEntity
{
    public const int MaxNameLength = 200;
    public const int MaxUnitLength = 32;
    public const decimal MaximumQuantity = 99999999999999.9999m;
    public const decimal MaximumAmount = OfferActivitySection.MaximumPriceAmount;

    private OfferManualItem()
    {
    }

    public Guid OfferId { get; private set; }
    public Offer Offer { get; private set; } = null!;
    public OfferManualItemKind Kind { get; private set; }
    public string Name { get; private set; } = string.Empty;
    public decimal Quantity { get; private set; }
    public string Unit { get; private set; } = string.Empty;
    public decimal UnitPrice { get; private set; }
    public int SortOrder { get; private set; }

    internal static OfferManualItem Create(
        Offer offer,
        int sortOrder,
        OfferManualItemKind kind,
        string name,
        decimal quantity,
        string unit,
        decimal unitPrice)
    {
        var item = new OfferManualItem
        {
            Id = Guid.NewGuid(),
            OfferId = offer.Id,
            Offer = offer,
            SortOrder = sortOrder
        };
        item.Update(kind, name, quantity, unit, unitPrice);
        return item;
    }

    internal void Update(
        OfferManualItemKind kind, string name, decimal quantity, string unit, decimal unitPrice)
    {
        var normalizedName = NormalizeText(name, MaxNameLength, nameof(name));
        var normalizedUnit = NormalizeText(unit, MaxUnitLength, nameof(unit));
        _ = CalculateLineTotal(kind, quantity, unitPrice);

        Kind = kind;
        Name = normalizedName;
        Quantity = quantity;
        Unit = normalizedUnit;
        UnitPrice = unitPrice;
    }

    public decimal CalculateLineTotal() => CalculateLineTotal(Kind, Quantity, UnitPrice);

    public static decimal CalculateLineTotal(
        OfferManualItemKind kind, decimal quantity, decimal unitPrice)
    {
        if (kind is not (OfferManualItemKind.Activity or OfferManualItemKind.Product))
        {
            throw new ArgumentOutOfRangeException(nameof(kind));
        }

        OfferQuantity.ValidateInput(quantity, nameof(quantity));
        ArgumentOutOfRangeException.ThrowIfGreaterThan(quantity, MaximumQuantity);
        if (unitPrice < 0m || unitPrice > MaximumAmount || decimal.Round(unitPrice, 2) != unitPrice)
        {
            throw new ArgumentOutOfRangeException(nameof(unitPrice));
        }

        if (unitPrice == 0m && kind == OfferManualItemKind.Product)
        {
            throw new InvalidOperationException("A manual product requires a positive unit price.");
        }

        decimal total;
        try
        {
            total = decimal.Round(quantity * unitPrice, 2, MidpointRounding.AwayFromZero);
        }
        catch (OverflowException exception)
        {
            throw new InvalidOperationException("The manual item total exceeds the supported EUR range.", exception);
        }

        if (total > MaximumAmount)
        {
            throw new InvalidOperationException("The manual item total exceeds the supported EUR range.");
        }

        if (unitPrice > 0m && total == 0m)
        {
            throw new InvalidOperationException("With a positive unit price, the item total must be at least EUR 0.01.");
        }

        return total;
    }

    private static string NormalizeText(string value, int maximumLength, string parameterName)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(value, parameterName);
        var normalized = value.Trim();
        if (normalized.Length > maximumLength)
        {
            throw new ArgumentException($"Use at most {maximumLength} characters.", parameterName);
        }

        return normalized;
    }

    internal OfferManualItem CopyTo(Offer offer) => new()
    {
        Id = Guid.NewGuid(),
        OfferId = offer.Id,
        Offer = offer,
        Kind = Kind,
        Name = Name,
        Quantity = Quantity,
        Unit = Unit,
        UnitPrice = UnitPrice,
        SortOrder = SortOrder
    };
}
