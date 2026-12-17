using Application.Proposals;
using Domain.Entities;
using Domain.SeedWork.Enums;
using QuestPDF.Fluent;
using QuestPDF.Infrastructure;
using static Infrastructure.Proposals.ProposalPdfFormatting;

namespace Infrastructure.Proposals;

internal static class ProposalPdfBreakdownTable
{
    private static readonly (int Value, string Symbol)[] RomanNumerals =
    [
        (1000, "M"), (900, "CM"), (500, "D"), (400, "CD"), (100, "C"), (90, "XC"), (50, "L"),
        (40, "XL"), (10, "X"), (9, "IX"), (5, "V"), (4, "IV"), (1, "I")
    ];

    public static void Compose(
        ColumnDescriptor column,
        Proposal proposal,
        ProposalBreakdownDto breakdown,
        ProposalPdfFormatting formatting)
    {
        var sections = proposal.Activities.SelectMany(activity => activity.Sections).ToDictionary(section => section.Id);
        var manualItems = proposal.ManualItems.ToDictionary(item => item.Id);
        var sectionNumber = 0;

        foreach (var activity in breakdown.Activities)
        {
            var title = $"{RomanNumeral(++sectionNumber)}. {activity.Name}";
            ComposeTable(column, title, formatting.Money(activity.Total), table =>
            {
                if (!string.IsNullOrWhiteSpace(activity.Description))
                {
                    table.Cell().ColumnSpan(6).Element(CellStyle).Text(activity.Description).FontColor(DarkBackground);
                }

                if (manualItems.TryGetValue(activity.Id, out var manual))
                {
                    LaborRow(table, "1.", manual.Name, manual.Unit, manual.Quantity,
                        formatting.Money(manual.UnitPrice), formatting.Money(manual.LineTotal));
                    return;
                }

                var laborNumber = 0;
                foreach (var section in activity.Sections)
                {
                    var source = sections[section.Id];
                    var unit = UnitLabel(section.MeasurementUnit);
                    var laborPrice = source.PricingMode switch
                    {
                        ActivityPricingMode.Fixed => $"{formatting.Money(source.PriceAmount!.Value)}\nфиксирана",
                        ActivityPricingMode.PerMeasurement => $"{formatting.Money(source.PriceAmount!.Value)} / {unit}",
                        _ => "Без начисление"
                    };

                    LaborRow(table, $"{++laborNumber}.", source.Name ?? "Измерване", unit,
                        source.RequestedMeasurement, laborPrice, formatting.Money(section.LaborTotal));

                    var materialNumber = 0;
                    foreach (var material in section.Products)
                    {
                        MaterialRow(table, $"{laborNumber}.{++materialNumber}", material, formatting);
                    }
                }
            });
        }

        if (breakdown.StandaloneMaterials.Count > 0)
        {
            ComposeTable(column, $"{RomanNumeral(++sectionNumber)}. ДРУГИ МАТЕРИАЛИ", null, table =>
            {
                var materialNumber = 0;
                foreach (var material in breakdown.StandaloneMaterials)
                {
                    MaterialRow(table, $"{++materialNumber}.", material, formatting);
                }
            });
        }
    }

    private static void ComposeTable(
        ColumnDescriptor column,
        string title,
        string? subtotal,
        Action<TableDescriptor> composeRows)
    {
        column.Item().EnsureSpace(90).Column(section =>
        {
            section.Spacing(2);
            section.Item().Background("#D3D3D3").Padding(7).Row(row =>
            {
                row.Spacing(5);
                row.RelativeItem(4).AlignMiddle().Text(title).FontSize(14).Bold();
                if (subtotal is not null)
                {
                    row.RelativeItem().AlignMiddle().AlignRight().Text(subtotal).FontSize(11).Bold();
                }
            });

            section.Item().Table(table =>
            {
                table.ColumnsDefinition(columns =>
                {
                    columns.ConstantColumn(33);
                    columns.RelativeColumn(4.1f);
                    columns.RelativeColumn(0.95f);
                    columns.RelativeColumn(1.3f);
                    columns.RelativeColumn(1.35f);
                    columns.RelativeColumn(1.5f);
                });

                table.Header(header =>
                {
                    header.Cell().Element(HeaderStyle).AlignCenter().Text("№");
                    header.Cell().Element(HeaderStyle).Text("СМР / МАТЕРИАЛ");
                    header.Cell().Element(HeaderStyle).AlignCenter().Text("МЕРНА\nЕДИНИЦА");
                    header.Cell().Element(HeaderStyle).AlignCenter().Text("КОЛИЧЕСТВО");
                    header.Cell().Element(HeaderStyle).AlignRight().Text("ЕД. ЦЕНА");
                    header.Cell().Element(HeaderStyle).AlignRight().Text("СТОЙНОСТ");
                });

                composeRows(table);
            });
        });
    }

    private static void LaborRow(
        TableDescriptor table,
        string number,
        string name,
        string unit,
        decimal quantity,
        string price,
        string total)
    {
        // The number column already displays a matching prefix from the stored name.
        var label = name.StartsWith(number + " ", StringComparison.Ordinal) ? name[number.Length..].TrimStart() : name;

        table.Cell().Element(CellStyle).AlignMiddle().AlignCenter().Text(number);
        table.Cell().Element(CellStyle).Text(label).FontSize(11).Bold();
        table.Cell().Element(CellStyle).AlignMiddle().AlignCenter().Text(unit);
        table.Cell().Element(CellStyle).AlignMiddle().AlignCenter().Text(Quantity(quantity));
        table.Cell().Element(CellStyle).AlignMiddle().AlignRight().Text(price);
        table.Cell().Element(CellStyle).AlignMiddle().AlignRight().Text(total).Bold();
    }

    private static void MaterialRow(
        TableDescriptor table,
        string number,
        ProposalBreakdownMaterialDto material,
        ProposalPdfFormatting formatting)
    {
        var packageQuantity = material.PackageQuantity;
        var packageUnit = material.PackageUnit;
        var unit = packageQuantity is not null && packageUnit is not null ? "опак." : material.Unit ?? "бр.";

        table.Cell().Element(MaterialCellStyle).AlignMiddle().AlignCenter().Text(number);
        table.Cell().Element(MaterialCellStyle).PaddingLeft(8).Column(content =>
        {
            content.Spacing(2);
            content.Item().Text($"Материал · {material.Name}");
            if (packageQuantity is not null && packageUnit is not null)
            {
                content.Item().Text($"{Quantity(packageQuantity)} {UnitLabel(packageUnit)} в опаковка")
                    .FontSize(8).FontColor(DarkBackground);
            }

            if (material.IsOptionalPriceExcluded)
            {
                content.Item().Text("Незадължителен материал без цена · Изключен от сумата")
                    .FontSize(8).SemiBold();
            }

            if (material.UnitPrice is not null && material.ProductUrl is { } url && IsWebUrl(url))
            {
                content.Item().Text(text =>
                    text.Hyperlink("Виж продукта", url).FontSize(8).FontColor("#173E64").Underline());
            }
        });
        table.Cell().Element(MaterialCellStyle).AlignMiddle().AlignCenter().Text(unit);
        table.Cell().Element(MaterialCellStyle).AlignMiddle().AlignCenter().Text(Quantity(material.Quantity));
        table.Cell().Element(MaterialCellStyle).AlignMiddle().AlignRight().Text(MaterialPrice(material, formatting));
        table.Cell().Element(MaterialCellStyle).AlignMiddle().AlignRight()
            .Text(!material.IsOptionalPriceExcluded && material.Total is { } total ? formatting.Money(total) : "—").Bold();
    }

    private static string MaterialPrice(ProposalBreakdownMaterialDto material, ProposalPdfFormatting formatting)
    {
        if (material.IsOptionalPriceExcluded || material.UnitPrice is not { } amount)
        {
            return "—";
        }

        var price = formatting.Money(amount);
        return material.PriceBasis switch
        {
            "item" => $"{price}\nза брой",
            "package" => $"{price}\nза опаковка",
            "unit" => $"{price}\nза единица",
            _ => price
        };
    }

    private static bool IsWebUrl(string url) =>
        Uri.TryCreate(url, UriKind.Absolute, out var uri)
        && uri.Scheme is "http" or "https"
        && !string.IsNullOrEmpty(uri.Host);

    private static string UnitLabel(string unit) => unit switch
    {
        "piece" => "бр.",
        "pack" => "опак.",
        "box" => "кутия",
        "set" => "компл.",
        "roll" => "ролка",
        "bag" => "торба",
        "kg" => "кг",
        "g" => "г",
        "l" => "л",
        "ml" => "мл",
        "m" => "м",
        "cm" => "см",
        "m2" => "м²",
        "m3" => "м³",
        _ => unit
    };

    private static string RomanNumeral(int number)
    {
        var result = new System.Text.StringBuilder();
        foreach (var (value, symbol) in RomanNumerals)
        {
            while (number >= value)
            {
                result.Append(symbol);
                number -= value;
            }
        }

        return result.ToString();
    }

    private static IContainer HeaderStyle(IContainer container) =>
        container.Background(DarkBackground).Border(0.5f).BorderColor("#999999")
            .Padding(4).AlignMiddle().DefaultTextStyle(style => style.FontSize(8).SemiBold().FontColor("#FFFFFF"));

    private static IContainer MaterialCellStyle(IContainer container) => CellStyle(container.Background("#EFEFEF"));

    private static IContainer CellStyle(IContainer container) =>
        container.Border(0.5f).BorderColor("#999999").PaddingHorizontal(4).PaddingVertical(4);
}
