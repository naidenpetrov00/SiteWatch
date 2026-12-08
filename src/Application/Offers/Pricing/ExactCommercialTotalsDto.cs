using System.Globalization;

namespace Application.Offers.Pricing;

/// <summary>Commercial amounts and percentages as exact decimal strings.</summary>
public sealed record ExactCommercialTotalsDto(
    string? ActivitySubtotalBeforeDiscount,
    string ActivityDiscountPercentage,
    string? ActivityDiscountAmount,
    string? ActivityTotalAfterDiscount,
    string? ProductSubtotalBeforeDiscount,
    string ProductDiscountPercentage,
    string? ProductDiscountAmount,
    string? ProductTotalAfterDiscount,
    string? Total)
{
    public static ExactCommercialTotalsDto From(
        decimal? activitySubtotal, decimal activityDiscountPercentage,
        decimal? activityDiscountAmount, decimal? activityTotal,
        decimal? productSubtotal, decimal productDiscountPercentage,
        decimal? productDiscountAmount, decimal? productTotal, decimal? total) => new(
        FormatAmount(activitySubtotal),
        activityDiscountPercentage.ToString("0.##", CultureInfo.InvariantCulture),
        FormatAmount(activityDiscountAmount), FormatAmount(activityTotal),
        FormatAmount(productSubtotal),
        productDiscountPercentage.ToString("0.##", CultureInfo.InvariantCulture),
        FormatAmount(productDiscountAmount), FormatAmount(productTotal), FormatAmount(total));

    public static string? FormatAmount(decimal? amount) =>
        amount?.ToString("0.00", CultureInfo.InvariantCulture);
}
