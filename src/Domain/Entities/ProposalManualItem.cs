using Domain.SeedWork;
using Domain.SeedWork.Enums;

namespace Domain.Entities;

public sealed class ProposalManualItem : BaseEntity
{
    private ProposalManualItem()
    {
    }

    public Guid ProposalId { get; private set; }
    public Proposal Proposal { get; private set; } = null!;
    public Guid SourceOfferManualItemId { get; private set; }
    public OfferManualItemKind Kind { get; private set; }
    public string Name { get; private set; } = string.Empty;
    public decimal Quantity { get; private set; }
    public string Unit { get; private set; } = string.Empty;
    public decimal UnitPrice { get; private set; }
    public decimal LineTotal { get; private set; }
    public int SortOrder { get; private set; }

    internal static ProposalManualItem Create(Proposal proposal, OfferManualItem source) => new()
    {
        Id = Guid.NewGuid(),
        ProposalId = proposal.Id,
        Proposal = proposal,
        SourceOfferManualItemId = source.Id,
        Kind = source.Kind,
        Name = source.Name,
        Quantity = source.Quantity,
        Unit = source.Unit,
        UnitPrice = source.UnitPrice,
        LineTotal = source.CalculateLineTotal(),
        SortOrder = source.SortOrder
    };

    internal bool HasValidPricing()
    {
        try
        {
            return LineTotal == OfferManualItem.CalculateLineTotal(Kind, Quantity, UnitPrice);
        }
        catch (Exception exception) when (exception is ArgumentException or InvalidOperationException)
        {
            return false;
        }
    }
}
