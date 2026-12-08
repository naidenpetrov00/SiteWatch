using System.Security.Cryptography;
using System.Text.Json;
using Domain.SeedWork.Enums;

namespace Application.WorkPlans;

public static partial class PurchaseComparison
{
    public const string Manual = "Manual";
    public const string Complete = "CheapestCompleteList";
    public const string PerMaterial = "LowestPricePerMaterial";
    public const string Available = "Available";
    public const string Unconfirmed = "Availability Unconfirmed";
    public const string Insufficient = "Insufficient Availability";
    public const decimal MaximumCost = 9_999_999_999_999_999.99m;

    public static (decimal Quantity, decimal Cost)? Calculate(decimal quantity, decimal price, bool whole)
    {
        try
        {
            var purchased = whole ? decimal.Ceiling(quantity) : decimal.Round(quantity, 8, MidpointRounding.AwayFromZero);
            var cost = decimal.Round(purchased * price, 2, MidpointRounding.AwayFromZero);
            return purchased > 0 && purchased < 100_000_000_000_000_000_000m
                && price > 0 && price <= MaximumCost && cost <= MaximumCost
                ? (purchased, cost) : null;
        }
        catch (OverflowException)
        {
            return null;
        }
    }

    public static (PurchaseUnit Unit, decimal Multiplier)? CatalogUnit(
        decimal? size, string? packageUnit, string basis) => basis switch
    {
        "package" when size > 0 && packageUnit is not null =>
            (new PurchaseUnit("package", size, packageUnit, true), 1m),
        "item" when size is null && packageUnit is null =>
            (new PurchaseUnit("item", null, null, true), 1m),
        "item" when size > 0 && packageUnit == ProductPackageUnit.Piece.ToCode() =>
            (new PurchaseUnit("item", null, null, true), size.Value),
        _ => null
    };

    public static string Fingerprint<T>(T value) =>
        Convert.ToHexString(SHA256.HashData(JsonSerializer.SerializeToUtf8Bytes(value)));
}
