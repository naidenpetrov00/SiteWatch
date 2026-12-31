namespace Domain.Entities;

public sealed record InvoiceDraftPartyData(string? Name, string? Address, string? Eik, string? VatNumber);

public sealed record InvoiceDraftLineData(
    string? Code, string? Description, decimal? Quantity, string? Unit, decimal? UnitPrice,
    decimal? Discount, string? DiscountKind, decimal? Amount);

public sealed record InvoiceDraftData(
    InvoiceDraftPartyData Supplier,
    InvoiceDraftPartyData Recipient,
    string? InvoiceNumber,
    DateTimeOffset? Date,
    DateTimeOffset? TaxEventDate,
    DateTimeOffset? PaymentTerm,
    string? Currency,
    decimal? TotalValueExcludingVat,
    decimal? VatRate,
    decimal? Vat,
    decimal? TotalValueIncludingVat,
    string? PaymentMethod,
    string? Iban,
    IReadOnlyList<InvoiceDraftLineData> Lines);
