using Domain.Entities;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace Infrastructure.Data.Configurations;

internal sealed class WorkPlanConfiguration : IEntityTypeConfiguration<WorkPlan>,
    IEntityTypeConfiguration<WorkPlanProgress>, IEntityTypeConfiguration<WorkPurchaseList>,
    IEntityTypeConfiguration<WorkPurchaseLine>
{
    public void Configure(EntityTypeBuilder<WorkPlan> builder)
    {
        builder.ToTable("WorkPlans");
        builder.HasKey(plan => plan.ProposalId);
        builder.HasOne(plan => plan.Proposal).WithOne()
            .HasForeignKey<WorkPlan>(plan => plan.ProposalId).OnDelete(DeleteBehavior.Restrict);
        builder.HasIndex(plan => plan.AssigneeId);
        builder.Property(plan => plan.AssigneeId).HasMaxLength(450);
        builder.Property(plan => plan.StartedBy).HasMaxLength(450);
        builder.Property(plan => plan.Version).IsConcurrencyToken();
    }

    public void Configure(EntityTypeBuilder<WorkPlanProgress> builder)
    {
        builder.ToTable("WorkPlanProgress");
        builder.HasKey(row => new { row.ProposalId, row.ActivityRowId });
        builder.HasOne<WorkPlan>().WithMany().HasForeignKey(row => row.ProposalId);
        builder.Property(row => row.Note).HasMaxLength(1000);
        builder.Property(row => row.UpdatedBy).HasMaxLength(450);
    }

    public void Configure(EntityTypeBuilder<WorkPurchaseList> builder)
    {
        builder.ToTable("WorkPurchaseLists");
        builder.HasKey(list => list.Id);
        builder.HasAlternateKey(list => new { list.ProposalId, list.Id });
        builder.HasOne<WorkPlan>().WithMany().HasForeignKey(list => list.ProposalId);
        builder.HasIndex(list => new { list.ProposalId, list.RetailerId })
            .IsUnique().HasFilter("[HasPlacedOrder] = 0");
        builder.Property(list => list.RetailerName).HasMaxLength(Retailer.MaxDisplayNameLength);
        builder.Property(list => list.DeliveryCost).HasPrecision(18, 2);
    }

    public void Configure(EntityTypeBuilder<WorkPurchaseLine> builder)
    {
        builder.ToTable("WorkPurchaseLines");
        builder.HasKey(row => new { row.ProposalId, row.MaterialId });
        builder.HasOne<WorkPurchaseList>().WithMany()
            .HasForeignKey(row => new { row.ProposalId, row.ListId })
            .HasPrincipalKey(list => new { list.ProposalId, list.Id }).OnDelete(DeleteBehavior.Restrict);
        builder.Property(row => row.Status).HasConversion<string>().HasMaxLength(16);
        builder.Property(row => row.Unit).HasMaxLength(80);
        builder.Property(row => row.PackageUnit).HasMaxLength(80);
        builder.Property(row => row.PackageSize).HasPrecision(28, 8);
        builder.Property(row => row.Quantity).HasPrecision(28, 8);
        builder.Property(row => row.VerifiedQuantity).HasPrecision(28, 8);
        builder.Property(row => row.UnitPrice).HasPrecision(18, 2);
        builder.Property(row => row.MaterialCost).HasPrecision(18, 2);
        builder.Property(row => row.VerifiedBy).HasMaxLength(450);
    }
}
