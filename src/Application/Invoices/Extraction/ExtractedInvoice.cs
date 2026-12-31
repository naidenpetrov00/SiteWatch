using System.Globalization;
using Domain.Entities;

namespace Application.Invoices.Extraction;

public sealed record ExtractedInvoice(
    bool IsInvoice,
    InvoiceDraftPartyData Supplier,
    InvoiceDraftPartyData Recipient,
    string? InvoiceNumber,
    string? Date,
    string? TaxEventDate,
    string? PaymentTerm,
    string? Currency,
    decimal? TotalValueExcludingVat,
    decimal? VatRate,
    decimal? Vat,
    decimal? TotalValueIncludingVat,
    string? PaymentMethod,
    string? Iban,
    IReadOnlyList<InvoiceDraftLineData> Lines);

public static class InvoiceExtractionValidation
{
    private static readonly InvoiceDraftPartyData EmptyParty = new(null, null, null, null);
    private static readonly InvoiceDraftLineData EmptyLine = new(null, null, null, null, null, null, null, null);

    public static InvoiceDraftData? Validate(ExtractedInvoice extraction)
    {
        if (!extraction.IsInvoice || extraction.Supplier is null || extraction.Recipient is null
            || extraction.Lines is null || extraction.Lines.Any(line => line is null))
        {
            return null;
        }

        var data = new InvoiceDraftData(
            ValidateParty(extraction.Supplier),
            ValidateParty(extraction.Recipient),
            Text(extraction.InvoiceNumber, 100),
            Date(extraction.Date),
            Date(extraction.TaxEventDate),
            Date(extraction.PaymentTerm),
            Currency(extraction.Currency),
            Number(extraction.TotalValueExcludingVat, 2),
            extraction.VatRate is >= 0 and <= 100 ? Number(extraction.VatRate, 2) : null,
            Number(extraction.Vat, 2),
            Number(extraction.TotalValueIncludingVat, 2),
            Text(extraction.PaymentMethod, 100),
            Iban(extraction.Iban),
            extraction.Lines.Select(ValidateLine).ToArray());

        return HasReadableData(data) ? data : null;
    }

    private static bool HasReadableData(InvoiceDraftData data) =>
        data.Supplier != EmptyParty || data.Recipient != EmptyParty
        || data.InvoiceNumber is not null || data.Date.HasValue || data.TaxEventDate.HasValue || data.PaymentTerm.HasValue
        || data.Currency is not null || data.TotalValueExcludingVat.HasValue || data.VatRate.HasValue || data.Vat.HasValue
        || data.TotalValueIncludingVat.HasValue || data.PaymentMethod is not null || data.Iban is not null
        || data.Lines.Any(line => line != EmptyLine);

    private static InvoiceDraftPartyData ValidateParty(InvoiceDraftPartyData party) => new(
        Text(party.Name, 250), Text(party.Address, 500), Eik(party.Eik), VatNumber(party.VatNumber));

    private static InvoiceDraftLineData ValidateLine(InvoiceDraftLineData line)
    {
        var discount = line.DiscountKind switch
        {
            "percent" when line.Discount is >= 0 and <= 100 => Number(line.Discount, 4),
            "amount" => Number(line.Discount, 4),
            _ => null
        };
        var discountKind = discount.HasValue ? line.DiscountKind : null;
        return new InvoiceDraftLineData(
            Text(line.Code, 100), Text(line.Description, 1000), Number(line.Quantity, 4), Text(line.Unit, 50),
            Number(line.UnitPrice, 4), discount, discountKind, Number(line.Amount, 2));
    }

    private static string? Text(string? value, int maxLength)
    {
        var trimmed = value?.Trim();
        return trimmed is { Length: > 0 } && trimmed.Length <= maxLength
            && !trimmed.Any(character => char.IsControl(character) && character is not ('\n' or '\r' or '\t'))
            ? trimmed
            : null;
    }

    private static string CompactIdentifier(string? value) => value is null
        ? string.Empty
        : string.Concat(value.Where(character => !char.IsWhiteSpace(character))).ToUpperInvariant();

    private static string? Eik(string? value)
    {
        var eik = CompactIdentifier(value);
        return eik.Length is 9 or 13 && eik.All(char.IsAsciiDigit) ? eik : null;
    }

    private static string? VatNumber(string? value)
    {
        var vat = CompactIdentifier(value);
        return vat.Length is >= 3 and <= 32 && vat.All(char.IsAsciiLetterOrDigit) && vat.Any(char.IsAsciiDigit)
            ? vat
            : null;
    }

    private static string? Currency(string? value)
    {
        var currency = value?.Trim().ToUpperInvariant();
        return currency is { Length: 3 } && currency.All(char.IsAsciiLetterUpper) ? currency : null;
    }

    private static string? Iban(string? value)
    {
        var iban = CompactIdentifier(value);
        return iban.Length is >= 15 and <= 34 && char.IsAsciiLetterUpper(iban[0]) && char.IsAsciiLetterUpper(iban[1])
            && char.IsAsciiDigit(iban[2]) && char.IsAsciiDigit(iban[3]) && iban.All(char.IsAsciiLetterOrDigit)
            ? iban
            : null;
    }

    private static DateTimeOffset? Date(string? value) =>
        DateOnly.TryParseExact(value, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var day)
            ? new DateTimeOffset(day.ToDateTime(TimeOnly.MinValue), TimeSpan.Zero)
            : null;

    private static decimal? Number(decimal? value, int scale)
    {
        // The invoice monetary and line columns use precision 18, with scale 2 or 4.
        var limit = scale == 2 ? 10_000_000_000_000_000m : 100_000_000_000_000m;
        return value is { } number && number > -limit && number < limit && decimal.Round(number, scale) == number
            ? number
            : null;
    }
}
