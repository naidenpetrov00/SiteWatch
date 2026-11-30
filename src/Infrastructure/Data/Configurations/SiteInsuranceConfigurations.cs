using Domain.Entities;
using Infrastructure.Insurance;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace Infrastructure.Data.Configurations;

public sealed class SiteInsurancePolicyConfiguration : IEntityTypeConfiguration<SiteInsurancePolicy>
{
    public void Configure(EntityTypeBuilder<SiteInsurancePolicy> builder)
    {
        builder.ToTable("SiteInsurancePolicies", table =>
        {
            table.HasCheckConstraint("CK_SiteInsurancePolicies_Period", "[StartDate] <= [EndDate]");
            table.HasCheckConstraint(
                "CK_SiteInsurancePolicies_VoidAudit",
                "([VoidedAt] IS NULL AND [VoidedByUserId] IS NULL) "
                + "OR ([VoidedAt] IS NOT NULL AND [VoidedByUserId] IS NOT NULL)");
            table.HasCheckConstraint(
                "CK_SiteInsurancePolicies_Document",
                "([DocumentBlobId] IS NULL AND [DocumentFileName] IS NULL) "
                + "OR ([DocumentBlobId] IS NOT NULL AND [DocumentFileName] IS NOT NULL)");
        });

        builder.Property(policy => policy.Insurer).HasMaxLength(SiteInsurancePolicy.MaxInsurerLength);
        builder.Property(policy => policy.PolicyNumber).HasMaxLength(SiteInsurancePolicy.MaxPolicyNumberLength);
        builder.Property(policy => policy.Coverage).HasConversion<string>().HasMaxLength(16);
        builder.Property(policy => policy.CoverageDescription).HasMaxLength(SiteInsurancePolicy.MaxCoverageDescriptionLength);
        builder.Property(policy => policy.ClaimsPhone).HasMaxLength(SiteInsurancePolicy.MaxPhoneLength);
        builder.Property(policy => policy.DocumentFileName).HasMaxLength(SiteInsurancePolicy.MaxDocumentFileNameLength);
        builder.Property(policy => policy.VoidedByUserId).HasMaxLength(450);
        builder.Property(policy => policy.CreatedBy).HasMaxLength(450);
        builder.Property(policy => policy.LastModifiedBy).HasMaxLength(450);
        builder.Property(policy => policy.RowVersion).IsRowVersion();

        builder.HasOne(policy => policy.Site).WithMany().HasForeignKey(policy => policy.SiteId)
            .OnDelete(DeleteBehavior.Restrict);
        builder.HasAlternateKey(policy => new { policy.SiteId, policy.Id });
        builder.HasIndex(policy => new { policy.SiteId, policy.StartDate });
        builder.HasIndex(policy => new { policy.EndDate, policy.Id }).HasFilter("[VoidedAt] IS NULL");
        builder.HasIndex(policy => policy.DocumentBlobId).IsUnique().HasFilter("[DocumentBlobId] IS NOT NULL");
    }
}

internal sealed class InsuranceDocumentCleanupConfiguration : IEntityTypeConfiguration<InsuranceDocumentCleanup>
{
    public void Configure(EntityTypeBuilder<InsuranceDocumentCleanup> builder)
    {
        builder.ToTable("InsuranceDocumentCleanups");
        builder.HasKey(cleanup => cleanup.BlobId);
        builder.Property(cleanup => cleanup.BlobId).ValueGeneratedNever();
        builder.HasIndex(cleanup => new { cleanup.NextAttemptAt, cleanup.BlobId });
    }
}

public sealed class SiteInsuranceRequestConfiguration : IEntityTypeConfiguration<SiteInsuranceRequest>
{
    public void Configure(EntityTypeBuilder<SiteInsuranceRequest> builder)
    {
        builder.ToTable("SiteInsuranceRequests", table =>
        {
            table.HasCheckConstraint(
                "CK_SiteInsuranceRequests_Result",
                "([Status] = N'PolicyIssued' AND [ResultPolicyId] IS NOT NULL) "
                + "OR ([Status] <> N'PolicyIssued' AND [ResultPolicyId] IS NULL)");
            table.HasCheckConstraint(
                "CK_SiteInsuranceRequests_Renewal",
                "[RenewalOfPolicyId] IS NULL OR [ResultPolicyId] IS NULL OR [RenewalOfPolicyId] <> [ResultPolicyId]");
        });

        builder.Property(request => request.SiteAddress).HasMaxLength(200);
        builder.Property(request => request.SubmittedByUserId).HasMaxLength(450);
        builder.Property(request => request.Coverage).HasConversion<string>().HasMaxLength(16);
        builder.Property(request => request.ContactPhone).HasMaxLength(SiteInsurancePolicy.MaxPhoneLength);
        builder.Property(request => request.Note).HasMaxLength(SiteInsuranceRequest.MaxNoteLength);
        builder.Property(request => request.Status).HasConversion<string>().HasMaxLength(32);
        builder.Property(request => request.TakenByUserId).HasMaxLength(450);
        builder.Property(request => request.ClosedByUserId).HasMaxLength(450);
        builder.Property(request => request.CreatedBy).HasMaxLength(450);
        builder.Property(request => request.LastModifiedBy).HasMaxLength(450);
        builder.Property(request => request.RowVersion).IsRowVersion();

        builder.HasOne(request => request.Site).WithMany().HasForeignKey(request => request.SiteId)
            .OnDelete(DeleteBehavior.Restrict);
        builder.HasOne<SiteInsurancePolicy>().WithMany()
            .HasForeignKey(request => new { request.SiteId, request.RenewalOfPolicyId })
            .HasPrincipalKey(policy => new { policy.SiteId, policy.Id })
            .OnDelete(DeleteBehavior.Restrict);
        builder.HasOne(request => request.ResultPolicy).WithMany()
            .HasForeignKey(request => new { request.SiteId, request.ResultPolicyId })
            .HasPrincipalKey(policy => new { policy.SiteId, policy.Id })
            .OnDelete(DeleteBehavior.Restrict);
        builder.HasIndex(request => request.ResultPolicyId).IsUnique()
            .HasDatabaseName(InsuranceStore.ResultPolicyIndex)
            .HasFilter("[ResultPolicyId] IS NOT NULL");
        builder.HasIndex(request => new { request.SiteId, request.SubmittedByUserId, request.Created });
        builder.HasIndex(request => new { request.SiteId, request.Status, request.Created });
    }
}
