using Domain.Entities;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace Infrastructure.Data.Configurations;

public sealed class InvoiceLineConfiguration : IEntityTypeConfiguration<InvoiceLine>
{
    public void Configure(EntityTypeBuilder<InvoiceLine> builder)
    {
        builder.ToTable("InvoiceLines");
        builder.HasIndex(line => new { line.InvoiceId, line.Position }).IsUnique();
        builder.Property(line => line.Code).HasMaxLength(100);
        builder.Property(line => line.Description).HasMaxLength(1000);
        builder.Property(line => line.Unit).HasMaxLength(50);
        builder.Property(line => line.Quantity).HasPrecision(18, 4);
        builder.Property(line => line.UnitPrice).HasPrecision(18, 4);
        builder.Property(line => line.Discount).HasPrecision(18, 4);
        builder.Property(line => line.DiscountKind).HasMaxLength(7);
        builder.Property(line => line.Amount).HasPrecision(18, 2);
    }
}
