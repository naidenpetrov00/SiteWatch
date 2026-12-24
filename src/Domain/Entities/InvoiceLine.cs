using Domain.SeedWork;

namespace Domain.Entities;

public sealed class InvoiceLine : BaseEntity
{
    private InvoiceLine()
    {
    }

    public Guid InvoiceId { get; private set; }
    public int Position { get; private set; }
    public string? Code { get; private set; }
    public string? Description { get; private set; }
    public decimal? Quantity { get; private set; }
    public string? Unit { get; private set; }
    public decimal? UnitPrice { get; private set; }
    public decimal? Discount { get; private set; }
    public decimal? Amount { get; private set; }
}
