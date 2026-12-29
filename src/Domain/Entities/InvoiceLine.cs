using Domain.SeedWork;

namespace Domain.Entities;

public sealed class InvoiceLine : BaseEntity
{
    private InvoiceLine()
    {
    }

    internal InvoiceLine(Guid invoiceId, int position)
    {
        InvoiceId = invoiceId;
        Position = position;
    }

    public Guid InvoiceId { get; private set; }
    public int Position { get; private set; }
    public string? Code { get; private set; }
    public string? Description { get; private set; }
    public decimal? Quantity { get; private set; }
    public string? Unit { get; private set; }
    public decimal? UnitPrice { get; private set; }
    public decimal? Discount { get; private set; }
    public string? DiscountKind { get; private set; }
    public decimal? Amount { get; private set; }

    internal InvoiceDraftLineData ToDraftData() =>
        new(Code, Description, Quantity, Unit, UnitPrice, Discount, DiscountKind, Amount);

    internal void SetDetails(InvoiceDraftLineData data)
    {
        Code = data.Code;
        Description = data.Description;
        Quantity = data.Quantity;
        Unit = data.Unit;
        UnitPrice = data.UnitPrice;
        Discount = data.Discount;
        DiscountKind = data.DiscountKind;
        Amount = data.Amount;
    }
}
