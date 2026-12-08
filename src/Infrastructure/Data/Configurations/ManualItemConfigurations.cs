using Domain.Entities;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace Infrastructure.Data.Configurations;

public sealed class OfferManualItemConfiguration : IEntityTypeConfiguration<OfferManualItem>
{
    public void Configure(EntityTypeBuilder<OfferManualItem> builder)
    {
        builder.ToTable("OfferManualItems");
        builder.Property(item => item.Kind).HasConversion<string>().HasMaxLength(16).IsRequired();
        builder.Property(item => item.Name).HasMaxLength(OfferManualItem.MaxNameLength).IsRequired();
        builder.Property(item => item.Unit).HasMaxLength(OfferManualItem.MaxUnitLength).IsRequired();
        builder.Property(item => item.Quantity).HasPrecision(18, 4);
        builder.Property(item => item.UnitPrice).HasPrecision(18, 2);
        builder.HasIndex(item => new { item.OfferId, item.SortOrder });
        builder.HasOne(item => item.Offer)
            .WithMany(offer => offer.ManualItems)
            .HasForeignKey(item => item.OfferId)
            .OnDelete(DeleteBehavior.Cascade);
    }
}

public sealed class ProposalManualItemConfiguration : IEntityTypeConfiguration<ProposalManualItem>
{
    public void Configure(EntityTypeBuilder<ProposalManualItem> builder)
    {
        builder.ToTable("ProposalManualItems");
        builder.Property(item => item.Kind).HasConversion<string>().HasMaxLength(16).IsRequired();
        builder.Property(item => item.Name).HasMaxLength(OfferManualItem.MaxNameLength).IsRequired();
        builder.Property(item => item.Unit).HasMaxLength(OfferManualItem.MaxUnitLength).IsRequired();
        builder.Property(item => item.Quantity).HasPrecision(18, 4);
        builder.Property(item => item.UnitPrice).HasPrecision(18, 2);
        builder.Property(item => item.LineTotal).HasPrecision(18, 2);
        builder.HasIndex(item => new { item.ProposalId, item.SortOrder });
        builder.HasOne(item => item.Proposal)
            .WithMany(proposal => proposal.ManualItems)
            .HasForeignKey(item => item.ProposalId)
            .OnDelete(DeleteBehavior.Cascade);
    }
}
