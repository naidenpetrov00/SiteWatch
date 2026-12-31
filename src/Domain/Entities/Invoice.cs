using Ardalis.GuardClauses;
using Domain.SeedWork;
using Domain.SeedWork.Enums;

namespace Domain.Entities;

public sealed class Invoice : BaseAuditableEntity, IHasNumberId
{
    private readonly HashSet<SitePayment> _sitePayments = [];
    private readonly List<InvoiceLine> _lines = [];

    private Invoice()
    {
    }

    public Guid? SupplierId { get; private set; }
    public Person? Supplier { get; private set; }
    public Guid? SubmittedFromSiteId { get; private set; }
    public Site? SubmittedFromSite { get; private set; }
    public int NumberId { get; private set; }
    public InvoiceStatus Status { get; private set; }
    public InvoiceExtractionStatus ExtractionStatus { get; private set; }
    public int ExtractionAttempts { get; private set; }
    public DateTimeOffset? ExtractionNextAttemptAt { get; private set; }
    public Guid? ExtractionLeaseId { get; private set; }
    public DateTimeOffset? ExtractionLeaseExpiresAt { get; private set; }
    public bool IsComplete => Status == InvoiceStatus.Complete;
    public bool HasReviewedDocument => IsComplete && SupplierName is not null;
    public string? InvoiceNumber { get; private set; }
    public DateTimeOffset? Date { get; private set; }
    public string? TaxIdentifier { get; private set; }
    public string? Address { get; private set; }
    public string? SupplierName { get; private set; }
    public string? SupplierVatNumber { get; private set; }
    public string? RecipientName { get; private set; }
    public string? RecipientAddress { get; private set; }
    public string? RecipientEik { get; private set; }
    public string? RecipientVatNumber { get; private set; }
    public DateTimeOffset? TaxEventDate { get; private set; }
    public string? Currency { get; private set; }
    public string? Iban { get; private set; }
    public string? Email { get; private set; }
    public string? PhoneNumber { get; private set; }
    public string? ContactPerson { get; private set; }
    public DateTimeOffset? PaymentTerm { get; private set; }
    public decimal? TotalValueExcludingVat { get; private set; }
    public decimal? VatRate { get; private set; }
    public decimal? Vat { get; private set; }
    public decimal? TotalValueIncludingVat { get; private set; }
    public DateTimeOffset? PaymentDate { get; private set; }
    public DateTimeOffset? PaymentTime { get; private set; }
    public string? PaymentMethod { get; private set; }
    public IReadOnlyCollection<SitePayment> SitePayments => _sitePayments;
    public IReadOnlyCollection<InvoiceLine> Lines => _lines;

    public static Invoice CreateDraft(Guid id, Site? submittedFromSite = null, bool requestExtraction = false) => new()
    {
        Id = Guard.Against.Default(id),
        Created = DateTimeOffset.UtcNow,
        SubmittedFromSiteId = submittedFromSite?.Id,
        SubmittedFromSite = submittedFromSite,
        Status = InvoiceStatus.PendingReview,
        ExtractionStatus = requestExtraction ? InvoiceExtractionStatus.Pending : InvoiceExtractionStatus.NotRequested
    };

    public void ApplyDraftExtraction(InvoiceDraftData data)
    {
        if (Status != InvoiceStatus.PendingReview)
        {
            throw new InvalidOperationException("Extraction can only update an invoice awaiting review.");
        }

        ApplyDraftData(data);
    }

    public void ApproveDraft(
        InvoiceDraftData data,
        Person supplier,
        string? email,
        string? phoneNumber,
        string contactPerson,
        DateTimeOffset? paymentDate,
        DateTimeOffset? paymentTime)
    {
        if (Status != InvoiceStatus.PendingReview)
        {
            throw new InvalidOperationException("Only a draft awaiting review can be approved.");
        }

        if (data is not
            {
                Supplier: { Eik: { } eik, Address: { } address, Name: not null },
                InvoiceNumber: { } invoiceNumber,
                Date: { } date,
                PaymentTerm: { } paymentTerm,
                TotalValueExcludingVat: { } net,
                Vat: { } vat,
                TotalValueIncludingVat: { } total,
                PaymentMethod: { } paymentMethod
            })
        {
            throw new ArgumentException("Approval requires the completed invoice values.", nameof(data));
        }

        ApplyDraftData(data);
        SetStructuredData(supplier.Id, supplier, invoiceNumber, date, eik, address, email, phoneNumber,
            contactPerson, paymentTerm, net, data.VatRate, vat, total, paymentMethod, paymentDate, paymentTime);

        if (ExtractionStatus is InvoiceExtractionStatus.Pending or InvoiceExtractionStatus.Processing)
        {
            ExtractionStatus = InvoiceExtractionStatus.NotRequested;
        }

        ExtractionNextAttemptAt = null;
        ExtractionLeaseId = null;
        ExtractionLeaseExpiresAt = null;
    }

    public bool MatchesApproval(
        InvoiceDraftData data, Guid supplierId, DateTimeOffset? paymentDate, DateTimeOffset? paymentTime)
    {
        if (!HasReviewedDocument || SupplierId != supplierId || PaymentDate != paymentDate || PaymentTime != paymentTime)
        {
            return false;
        }

        var storedDetails = new InvoiceDraftData(
            new InvoiceDraftPartyData(SupplierName, Address, TaxIdentifier, SupplierVatNumber),
            new InvoiceDraftPartyData(RecipientName, RecipientAddress, RecipientEik, RecipientVatNumber),
            InvoiceNumber, Date, TaxEventDate, PaymentTerm, Currency, TotalValueExcludingVat, VatRate, Vat,
            TotalValueIncludingVat, PaymentMethod, Iban, data.Lines);

        return storedDetails == data
            && _lines.OrderBy(line => line.Position).Select(line => line.ToDraftData()).SequenceEqual(data.Lines);
    }

    private void ApplyDraftData(InvoiceDraftData data)
    {
        SupplierName = data.Supplier.Name;
        Address = data.Supplier.Address;
        TaxIdentifier = data.Supplier.Eik;
        SupplierVatNumber = data.Supplier.VatNumber;
        RecipientName = data.Recipient.Name;
        RecipientAddress = data.Recipient.Address;
        RecipientEik = data.Recipient.Eik;
        RecipientVatNumber = data.Recipient.VatNumber;
        InvoiceNumber = data.InvoiceNumber;
        Date = data.Date;
        TaxEventDate = data.TaxEventDate;
        PaymentTerm = data.PaymentTerm;
        Currency = data.Currency;
        TotalValueExcludingVat = data.TotalValueExcludingVat;
        VatRate = data.VatRate;
        Vat = data.Vat;
        TotalValueIncludingVat = data.TotalValueIncludingVat;
        PaymentMethod = data.PaymentMethod;
        Iban = data.Iban;

        _lines.RemoveAll(line => line.Position > data.Lines.Count);
        var existingLines = _lines.ToDictionary(line => line.Position);
        for (var index = 0; index < data.Lines.Count; index++)
        {
            var position = index + 1;
            if (!existingLines.TryGetValue(position, out var line))
            {
                line = new InvoiceLine(Id, position);
                _lines.Add(line);
            }

            line.SetDetails(data.Lines[index]);
        }
    }

    public static Invoice Create(
        Guid supplierId,
        Person supplier,
        string invoiceNumber,
        DateTimeOffset date,
        string taxIdentifier,
        string address,
        string? email,
        string? phoneNumber,
        string contactPerson,
        DateTimeOffset paymentTerm,
        decimal totalValueExcludingVat,
        decimal vat,
        decimal totalValueIncludingVat,
        string paymentMethod,
        DateTimeOffset? paymentDate = null,
        DateTimeOffset? paymentTime = null,
        decimal? vatRate = null)
    {
        var invoice = new Invoice
        {
            Id = Guid.NewGuid(),
            Created = DateTimeOffset.UtcNow,
        };

        invoice.SetStructuredData(
            supplierId,
            supplier,
            invoiceNumber,
            date,
            taxIdentifier,
            address,
            email,
            phoneNumber,
            contactPerson,
            paymentTerm,
            totalValueExcludingVat,
            vatRate,
            vat,
            totalValueIncludingVat,
            paymentMethod,
            paymentDate,
            paymentTime);

        return invoice;
    }

    public static Invoice CreateIncomplete(Guid id, Site submittedFromSite)
    {
        var normalizedSite = Guard.Against.Null(submittedFromSite);

        return new Invoice
        {
            Id = Guard.Against.Default(id),
            Created = DateTimeOffset.UtcNow,
            SubmittedFromSiteId = normalizedSite.Id,
            SubmittedFromSite = normalizedSite,
            Status = InvoiceStatus.Incomplete
        };
    }

    public void CompleteOrUpdate(
        Guid supplierId,
        Person supplier,
        string invoiceNumber,
        DateTimeOffset date,
        string taxIdentifier,
        string address,
        string? email,
        string? phoneNumber,
        string contactPerson,
        DateTimeOffset paymentTerm,
        decimal totalValueExcludingVat,
        decimal? vatRate,
        decimal vat,
        decimal totalValueIncludingVat,
        string paymentMethod,
        DateTimeOffset? paymentDate = null,
        DateTimeOffset? paymentTime = null)
    {
        SetStructuredData(
            supplierId,
            supplier,
            invoiceNumber,
            date,
            taxIdentifier,
            address,
            email,
            phoneNumber,
            contactPerson,
            paymentTerm,
            totalValueExcludingVat,
            vatRate,
            vat,
            totalValueIncludingVat,
            paymentMethod,
            paymentDate,
            paymentTime);
    }

    public void ReplaceSitePayments(IEnumerable<SitePayment> sitePayments)
    {
        var normalizedSitePayments = Guard.Against.Null(sitePayments).ToList();

        if (normalizedSitePayments.Any(sitePayment => sitePayment.InvoiceId != Id))
        {
            throw new ArgumentException("Every site payment must belong to this invoice.", nameof(sitePayments));
        }

        if (normalizedSitePayments.Select(sitePayment => sitePayment.SiteId).Distinct().Count()
            != normalizedSitePayments.Count)
        {
            throw new ArgumentException("A site can only be allocated once per invoice.", nameof(sitePayments));
        }

        if (normalizedSitePayments.Count > 0 && !TotalValueIncludingVat.HasValue)
        {
            throw new InvalidOperationException(
                "Site payments cannot be assigned until the invoice is complete.");
        }

        if (TotalValueIncludingVat.HasValue
            && normalizedSitePayments.Sum(sitePayment => sitePayment.Amount)
                > TotalValueIncludingVat.Value)
        {
            throw new ArgumentException(
                "The allocated total cannot exceed the invoice total including VAT.",
                nameof(sitePayments));
        }

        _sitePayments.Clear();
        foreach (var sitePayment in normalizedSitePayments)
        {
            _sitePayments.Add(sitePayment);
        }
    }

    private void SetStructuredData(
        Guid supplierId,
        Person supplier,
        string invoiceNumber,
        DateTimeOffset date,
        string taxIdentifier,
        string address,
        string? email,
        string? phoneNumber,
        string contactPerson,
        DateTimeOffset paymentTerm,
        decimal totalValueExcludingVat,
        decimal? vatRate,
        decimal vat,
        decimal totalValueIncludingVat,
        string paymentMethod,
        DateTimeOffset? paymentDate,
        DateTimeOffset? paymentTime)
    {
        var normalizedSupplier = Guard.Against.Null(supplier, nameof(supplier));
        if (normalizedSupplier.Id != supplierId)
        {
            throw new ArgumentException("SupplierId must match the supplied supplier.", nameof(supplierId));
        }

        SupplierId = supplierId;
        Supplier = normalizedSupplier;
        InvoiceNumber = NormalizeRequiredText(invoiceNumber, nameof(invoiceNumber));
        Date = date;
        TaxIdentifier = NormalizeRequiredText(taxIdentifier, nameof(taxIdentifier));
        Address = NormalizeRequiredText(address, nameof(address));
        Email = NormalizeOptionalText(email);
        PhoneNumber = NormalizeOptionalText(phoneNumber);
        ContactPerson = NormalizeRequiredText(contactPerson, nameof(contactPerson));
        PaymentTerm = paymentTerm;
        TotalValueExcludingVat = totalValueExcludingVat;
        VatRate = vatRate;
        Vat = vat;
        TotalValueIncludingVat = totalValueIncludingVat;
        PaymentMethod = NormalizeRequiredText(paymentMethod, nameof(paymentMethod));
        PaymentDate = paymentDate;
        PaymentTime = paymentTime;
        Status = InvoiceStatus.Complete;
    }

    private static string NormalizeRequiredText(string value, string parameterName) =>
        Guard.Against.NullOrWhiteSpace(value, parameterName).Trim();

    private static string? NormalizeOptionalText(string? value) =>
        string.IsNullOrWhiteSpace(value) ? null : value.Trim();
}
