using Domain.Entities;
using Domain.SeedWork.Enums;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace Infrastructure.Data.Configurations;

public class InvoiceConfiguration : IEntityTypeConfiguration<Invoice>
{
    public void Configure(EntityTypeBuilder<Invoice> builder)
    {
        builder.ToTable("Invoices");
        builder.Ignore(invoice => invoice.IsComplete);
        builder.Ignore(invoice => invoice.HasReviewedDocument);

        builder.Property(invoice => invoice.NumberId)
            .ValueGeneratedOnAdd()
            .HasDefaultValueSql("NEXT VALUE FOR [dbo].[InvoiceNumberIds]")
            .IsRequired();

        builder.Property(invoice => invoice.InvoiceNumber)
            .HasMaxLength(100)
            .IsRequired(false);

        builder.Property(invoice => invoice.Status)
            .HasConversion<int>()
            .HasDefaultValue(InvoiceStatus.Complete)
            .HasSentinel(InvoiceStatus.Complete)
            .IsRequired();

        builder.Property(invoice => invoice.ExtractionStatus)
            .HasDefaultValue(InvoiceExtractionStatus.NotRequested);
        builder.Property(invoice => invoice.ExtractionAttempts).HasDefaultValue(0);
        builder.HasIndex(invoice => new { invoice.Status, invoice.ExtractionStatus, invoice.ExtractionNextAttemptAt });

        builder.Property(invoice => invoice.TaxIdentifier)
            .HasColumnName("Eik")
            .HasMaxLength(13)
            .IsRequired(false);

        builder.Property(invoice => invoice.Address)
            .HasMaxLength(500)
            .IsRequired(false);

        builder.Property(invoice => invoice.SupplierName).HasMaxLength(250);
        builder.Property(invoice => invoice.SupplierVatNumber).HasMaxLength(32);
        builder.Property(invoice => invoice.RecipientName).HasMaxLength(250);
        builder.Property(invoice => invoice.RecipientAddress).HasMaxLength(500);
        builder.Property(invoice => invoice.RecipientEik).HasMaxLength(13);
        builder.Property(invoice => invoice.RecipientVatNumber).HasMaxLength(32);
        builder.Property(invoice => invoice.Currency).HasMaxLength(3);
        builder.Property(invoice => invoice.Iban).HasMaxLength(34);

        builder.Property(invoice => invoice.Email)
            .HasMaxLength(256)
            .IsRequired(false);

        builder.Property(invoice => invoice.PhoneNumber)
            .HasMaxLength(50)
            .IsRequired(false);

        builder.Property(invoice => invoice.ContactPerson)
            .HasMaxLength(200)
            .IsRequired(false);

        builder.Property(invoice => invoice.PaymentTerm)
            .IsRequired(false);

        builder.Property(invoice => invoice.TotalValueExcludingVat)
            .HasPrecision(18, 2)
            .IsRequired(false);

        builder.Property(invoice => invoice.VatRate)
            .HasPrecision(5, 2)
            .IsRequired(false);

        builder.Property(invoice => invoice.Vat)
            .HasPrecision(18, 2)
            .IsRequired(false);

        builder.Property(invoice => invoice.TotalValueIncludingVat)
            .HasPrecision(18, 2)
            .IsRequired(false);

        builder.Property(invoice => invoice.PaymentMethod)
            .HasMaxLength(100)
            .IsRequired(false);

        builder.HasIndex(invoice => invoice.SupplierId);
        builder.HasIndex(invoice => invoice.InvoiceNumber);
        builder.HasIndex(invoice => invoice.Date);
        builder.HasIndex(invoice => invoice.SubmittedFromSiteId);

        builder.HasOne(invoice => invoice.Supplier)
            .WithMany()
            .HasForeignKey(invoice => invoice.SupplierId)
            .OnDelete(DeleteBehavior.Restrict);

        builder.HasOne(invoice => invoice.SubmittedFromSite)
            .WithMany()
            .HasForeignKey(invoice => invoice.SubmittedFromSiteId)
            .OnDelete(DeleteBehavior.Restrict);

        builder.HasMany(invoice => invoice.Lines)
            .WithOne()
            .HasForeignKey(line => line.InvoiceId)
            .OnDelete(DeleteBehavior.Cascade);
    }
}
