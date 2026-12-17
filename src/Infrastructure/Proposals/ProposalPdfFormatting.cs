using System.Globalization;

namespace Infrastructure.Proposals;

internal sealed class ProposalPdfFormatting(string currencyCode)
{
    public const string DarkBackground = "#555555";

    public static CultureInfo Culture { get; } = CultureInfo.GetCultureInfo("bg-BG");

    private readonly string currency = currencyCode == "EUR" ? "€" : currencyCode;

    public string Money(decimal amount) => $"{amount.ToString("N2", Culture)} {currency}";

    public string Money(string amount) => Money(decimal.Parse(amount, CultureInfo.InvariantCulture));

    public static string Quantity(decimal quantity) => quantity.ToString("0.########", Culture);

    public static string Quantity(string quantity) => Quantity(decimal.Parse(quantity, CultureInfo.InvariantCulture));
}
