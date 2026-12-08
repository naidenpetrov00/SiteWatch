using System.Globalization;
using Domain.Entities;
using Domain.SeedWork.Enums;

namespace Application.Offers;

/// <summary>A manual item with exact decimal strings for its quantity and EUR amounts.</summary>
public sealed record OfferManualItemDto(
    Guid Id, string Kind, string Name, string Quantity, string Unit, string UnitPrice, string LineTotal)
{
    public static OfferManualItemDto From(OfferManualItem item) => Create(
        item.Id, item.Kind, item.Name, item.Quantity,
        item.Unit, item.UnitPrice, item.CalculateLineTotal());

    public static OfferManualItemDto From(ProposalManualItem item) => Create(
        item.Id, item.Kind, item.Name, item.Quantity,
        item.Unit, item.UnitPrice, item.LineTotal);

    private static OfferManualItemDto Create(
        Guid id, OfferManualItemKind kind, string name, decimal quantity, string unit,
        decimal unitPrice, decimal lineTotal) => new(
        id, kind.ToString().ToLowerInvariant(), name,
        quantity.ToString("0.####", CultureInfo.InvariantCulture), unit,
        unitPrice.ToString("0.00", CultureInfo.InvariantCulture),
        lineTotal.ToString("0.00", CultureInfo.InvariantCulture));
}
