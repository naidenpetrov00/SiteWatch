using System.Globalization;
using Ardalis.GuardClauses;
using Application.Invoices.Commands;
using Application.Invoices.Queries;
using Application.SeedWork.Interfaces;
using Application.SeedWork.Models;
using Application.SeedWork.Queries;
using AutoMapper;
using AutoMapper.QueryableExtensions;
using Domain.Entities;
using Domain.SeedWork.Enums;
using Infrastructure.Data;
using Infrastructure.Invoices.Extraction;
using FluentValidation;
using FluentValidation.Results;
using Microsoft.EntityFrameworkCore;

namespace Infrastructure.Invoices.Services;

public sealed class InvoiceService(
    ApplicationDbContext dbContext, IMapper mapper, InvoiceExtractionOptions extractionOptions)
    : IInvoiceService, IInvoiceDraftApprovalService
{
    public async Task CreateDraftAsync(Guid invoiceId, CancellationToken cancellationToken)
    {
        dbContext.Invoices.Add(Invoice.CreateDraft(invoiceId, requestExtraction: extractionOptions.Enabled));
        await dbContext.SaveChangesAsync(cancellationToken);
    }

    public async Task<PagedResult<InvoiceDraftSummary>> ListDraftsAsync(
        ListInvoiceDraftsQuery request, CancellationToken cancellationToken)
    {
        var drafts = ReviewDrafts();
        var totalCount = await drafts.CountAsync(cancellationToken);
        var offset = (long)request.PageIndex * request.PageSize;
        if (offset >= totalCount)
        {
            return new PagedResult<InvoiceDraftSummary>([], totalCount, totalCount);
        }

        var items = await drafts
            .OrderBy(invoice => invoice.ExtractionStatus == InvoiceExtractionStatus.Pending
                || invoice.ExtractionStatus == InvoiceExtractionStatus.Processing)
            .ThenByDescending(invoice => invoice.Created)
            .ThenByDescending(invoice => invoice.NumberId)
            .ThenBy(invoice => invoice.Id)
            .Skip((int)offset)
            .Take(request.PageSize)
            .Select(invoice => new InvoiceDraftSummary(invoice.Id, invoice.NumberId, invoice.Created)
            {
                ExtractionStatus = invoice.ExtractionStatus,
                SourceSite = invoice.SubmittedFromSite == null
                    ? null
                    : new InvoiceDraftSourceSite(invoice.SubmittedFromSite.Id, invoice.SubmittedFromSite.Name.Value)
            })
            .ToListAsync(cancellationToken);

        return new PagedResult<InvoiceDraftSummary>(items, totalCount, totalCount);
    }

    public async Task<InvoiceDraftDetails> GetDraftAsync(Guid invoiceId, CancellationToken cancellationToken)
    {
        var draft = await ReviewDrafts()
            .Where(invoice => invoice.Id == invoiceId)
            .Select(invoice => new InvoiceDraftDetails(
                invoice.Id,
                invoice.NumberId,
                invoice.Created,
                new InvoiceDraftParty(invoice.SupplierName, invoice.Address, invoice.TaxIdentifier, invoice.SupplierVatNumber),
                new InvoiceDraftParty(invoice.RecipientName, invoice.RecipientAddress, invoice.RecipientEik, invoice.RecipientVatNumber),
                invoice.InvoiceNumber,
                invoice.Date,
                invoice.TaxEventDate,
                invoice.PaymentTerm,
                invoice.Currency,
                invoice.TotalValueExcludingVat,
                invoice.VatRate,
                invoice.Vat,
                invoice.TotalValueIncludingVat,
                invoice.PaymentMethod,
                invoice.Iban,
                invoice.Lines
                    .OrderBy(line => line.Position)
                    .Select(line => new InvoiceDraftLine(
                        line.Position, line.Code, line.Description, line.Quantity, line.Unit,
                        line.UnitPrice, line.Discount, line.Amount)
                    {
                        DiscountKind = line.DiscountKind
                    })
                    .ToList())
            {
                ExtractionStatus = invoice.ExtractionStatus,
                SourceSite = invoice.SubmittedFromSite == null
                    ? null
                    : new InvoiceDraftSourceSite(invoice.SubmittedFromSite.Id, invoice.SubmittedFromSite.Name.Value)
            })
            .SingleOrDefaultAsync(cancellationToken);

        return draft ?? throw new NotFoundException(nameof(Invoice), invoiceId.ToString());
    }

    public Task<bool> DraftExistsAsync(Guid invoiceId, CancellationToken cancellationToken) =>
        dbContext.Invoices.AsNoTracking().AnyAsync(invoice => invoice.Id == invoiceId
            && (invoice.Status == InvoiceStatus.PendingReview
                || (invoice.Status == InvoiceStatus.Complete && invoice.SupplierName != null)), cancellationToken);

    public async Task EnsureDraftExistsAsync(Guid invoiceId, CancellationToken cancellationToken)
    {
        if (!await ReviewDrafts().AnyAsync(invoice => invoice.Id == invoiceId, cancellationToken))
        {
            throw new NotFoundException(nameof(Invoice), invoiceId.ToString());
        }
    }

    private IQueryable<Invoice> ReviewDrafts() => dbContext.Invoices
        .AsNoTracking()
        .Where(invoice => invoice.Status == InvoiceStatus.PendingReview);

    public async Task<InvoiceDraftApprovalResult> ApproveAsync(
        ApproveInvoiceDraftCommand command, CancellationToken cancellationToken)
    {
        var request = command.Request;
        var data = request.ToDraftData();

        await using var transaction = await dbContext.Database.BeginTransactionAsync(cancellationToken);
        // Acquire the same invoice-row write lock as extraction before reading or writing any lines.
        var reserved = await ReviewDrafts().Where(invoice => invoice.Id == command.InvoiceId)
            .ExecuteUpdateAsync(updates => updates
                .SetProperty(invoice => invoice.ExtractionLeaseId, (Guid?)null), cancellationToken);

        var invoice = await dbContext.Invoices.Include(item => item.Lines)
            .SingleOrDefaultAsync(item => item.Id == command.InvoiceId, cancellationToken);
        if (invoice is null)
        {
            return InvoiceDraftApprovalResult.NotFound;
        }

        if (reserved == 0)
        {
            return invoice.MatchesApproval(data, request.SupplierId, request.PaymentDate, request.PaymentTime)
                ? InvoiceDraftApprovalResult.Approved
                : InvoiceDraftApprovalResult.Conflict;
        }

        var net = data.TotalValueExcludingVat!.Value;
        var vat = data.Vat!.Value;
        var total = data.TotalValueIncludingVat!.Value;
        EnsureAmountsConfirmed(net, data.VatRate, vat, total, request.ConfirmAmountMismatch);

        var supplier = await GetSupplierDetailsAsync(
            request.SupplierId, cancellationToken, data.Supplier.Eik, data.Supplier.Address);
        invoice.ApproveDraft(data, supplier.Supplier, supplier.Email, supplier.PhoneNumber, supplier.ContactPerson,
            request.PaymentDate, request.PaymentTime);
        await dbContext.SaveChangesAsync(cancellationToken);
        await transaction.CommitAsync(cancellationToken);
        return InvoiceDraftApprovalResult.Approved;
    }

    public async Task<Guid> CreateAsync(CreateInvoiceCommand request, CancellationToken cancellationToken)
    {
        var supplierDetails = await GetSupplierDetailsAsync(
            request.SupplierId,
            cancellationToken);

        var date = ParseDateTimeOffset(request.Date, nameof(request.Date));
        var paymentTerm = ParseOptionalDateTimeOffset(request.PaymentTerm, nameof(request.PaymentTerm));
        var paymentDate = ParseOptionalDateTimeOffset(request.PaymentDate, nameof(request.PaymentDate));
        var paymentTime = ParseOptionalDateTimeOffset(request.PaymentTime, nameof(request.PaymentTime));
        var vatAmount = Math.Round(request.TotalValue * request.VatRate / 100m, 2, MidpointRounding.AwayFromZero);
        var totalValueIncludingVat = Math.Round(request.TotalValue + vatAmount, 2, MidpointRounding.AwayFromZero);

        var invoice = Invoice.Create(
            supplierDetails.Supplier.Id,
            supplierDetails.Supplier,
            request.InvoiceNumber,
            date,
            supplierDetails.TaxIdentifier,
            supplierDetails.Address,
            supplierDetails.Email,
            supplierDetails.PhoneNumber,
            supplierDetails.ContactPerson,
            paymentTerm,
            request.TotalValue,
            vatAmount,
            totalValueIncludingVat,
            request.PaymentMethod,
            paymentDate,
            paymentTime,
            request.VatRate
        );

        var sitePayments = await CreateSitePaymentsAsync(
            invoice,
            request.SiteAllocations,
            cancellationToken);
        invoice.ReplaceSitePayments(sitePayments);

        dbContext.Invoices.Add(invoice);
        await dbContext.SaveChangesAsync(cancellationToken);

        return invoice.Id;
    }

    public async Task CreateSiteDraftAsync(
        Guid invoiceId,
        Guid siteId,
        string userId,
        CancellationToken cancellationToken)
    {
        var site = await dbContext.Sites
            .Include(item => item.Users)
            .SingleOrDefaultAsync(
                item => item.Id == siteId && item.Users.Any(user => user.Id == userId),
                cancellationToken);

        if (site is null)
        {
            throw new NotFoundException(nameof(Site), siteId.ToString());
        }

        dbContext.Invoices.Add(Invoice.CreateDraft(invoiceId, site, extractionOptions.Enabled));
        await dbContext.SaveChangesAsync(cancellationToken);
    }

    public async Task UpdateAsync(
        UpdateInvoiceCommand request,
        CancellationToken cancellationToken)
    {
        var invoice = await dbContext.Invoices
            .Include(item => item.SitePayments)
            .SingleOrDefaultAsync(item => item.Id == request.InvoiceId
                && item.Status != InvoiceStatus.PendingReview, cancellationToken);

        if (invoice is null)
        {
            throw new NotFoundException(nameof(Invoice), request.InvoiceId.ToString());
        }

        var (net, vatRate, vatAmount, totalValueIncludingVat) = ResolveUpdateAmounts(invoice, request);
        var supplierDetails = await GetSupplierDetailsForUpdateAsync(invoice, request.SupplierId, cancellationToken);
        var date = ParseDateTimeOffset(request.Date, nameof(request.Date));
        var paymentTerm = ParseOptionalDateTimeOffset(request.PaymentTerm, nameof(request.PaymentTerm));
        var paymentDate = ParseOptionalDateTimeOffset(request.PaymentDate, nameof(request.PaymentDate));
        var paymentTime = ParseOptionalDateTimeOffset(request.PaymentTime, nameof(request.PaymentTime));
        if (request.SiteAllocations.Sum(allocation => allocation.Amount) > totalValueIncludingVat)
        {
            throw CreateValidationException(nameof(request.SiteAllocations),
                "The allocated total cannot exceed the invoice total including VAT.");
        }

        invoice.CompleteOrUpdate(
            supplierDetails.Supplier.Id,
            supplierDetails.Supplier,
            request.InvoiceNumber,
            date,
            supplierDetails.TaxIdentifier,
            supplierDetails.Address,
            supplierDetails.Email,
            supplierDetails.PhoneNumber,
            supplierDetails.ContactPerson,
            paymentTerm,
            net,
            vatRate,
            vatAmount,
            totalValueIncludingVat,
            request.PaymentMethod,
            paymentDate,
            paymentTime);

        var sitePayments = await CreateSitePaymentsAsync(
            invoice,
            request.SiteAllocations,
            cancellationToken);
        dbContext.SitePayments.RemoveRange(invoice.SitePayments);
        invoice.ReplaceSitePayments(sitePayments);
        await dbContext.SaveChangesAsync(cancellationToken);
    }

    private static (decimal Net, decimal? VatRate, decimal Vat, decimal Total) ResolveUpdateAmounts(
        Invoice invoice, UpdateInvoiceCommand request)
    {
        if (invoice.HasReviewedDocument)
        {
            var stored = (invoice.TotalValueExcludingVat!.Value, invoice.VatRate,
                invoice.Vat!.Value, invoice.TotalValueIncludingVat!.Value);
            if (request.ReviewedAmounts is { } reviewed)
            {
                var (net, rate, vat, total) = (reviewed.TotalValueExcludingVat!.Value, reviewed.VatRate,
                    reviewed.Vat!.Value, reviewed.TotalValueIncludingVat!.Value);
                if ((net, rate, vat, total) != stored)
                {
                    EnsureAmountsConfirmed(net, rate, vat, total, reviewed.ConfirmAmountMismatch);
                }

                return (net, rate, vat, total);
            }

            if (request.TotalValue != invoice.TotalValueExcludingVat || request.VatRate != (invoice.VatRate ?? 0m))
            {
                throw CreateValidationException(nameof(request.ReviewedAmounts), "Enter the amounts from the reviewed document.");
            }

            return stored;
        }

        if (request.ReviewedAmounts is not null)
        {
            throw CreateValidationException(nameof(request.ReviewedAmounts), "Document amounts require a reviewed invoice.");
        }

        if (request.TotalValue <= 0m)
        {
            throw CreateValidationException(nameof(request.TotalValue), "Total value must be greater than zero.");
        }

        var calculatedVat = Math.Round(request.TotalValue * request.VatRate / 100m, 2, MidpointRounding.AwayFromZero);
        var calculatedTotal = Math.Round(request.TotalValue + calculatedVat, 2, MidpointRounding.AwayFromZero);
        return (request.TotalValue, request.VatRate, calculatedVat, calculatedTotal);
    }

    private static void EnsureAmountsConfirmed(decimal net, decimal? rate, decimal vat, decimal total, bool confirmed)
    {
        var vatDiffers = rate is { } singleRate
            && Math.Round(net * singleRate / 100m, 2, MidpointRounding.AwayFromZero) != vat;
        if (!confirmed && (net + vat != total || vatDiffers))
        {
            throw CreateValidationException(nameof(ReviewedInvoiceAmountsInput.ConfirmAmountMismatch),
                "Confirm the amounts from the document when they differ from the calculated amounts.");
        }
    }

    public async Task UpdateSiteAllocationsAsync(
        UpdateInvoiceSiteAllocationsCommand request,
        CancellationToken cancellationToken)
    {
        var invoice = await dbContext.Invoices
            .Include(item => item.SitePayments)
            .SingleOrDefaultAsync(item => item.Id == request.InvoiceId
                && item.Status != InvoiceStatus.PendingReview, cancellationToken);

        if (invoice is null)
        {
            throw new NotFoundException(nameof(Invoice), request.InvoiceId.ToString());
        }

        if (!invoice.IsComplete || !invoice.TotalValueIncludingVat.HasValue)
        {
            throw CreateValidationException(
                nameof(request.SiteAllocations),
                "The invoice must be completed before site allocations can be updated.");
        }

        if (request.SiteAllocations.Sum(allocation => allocation.Amount)
            > invoice.TotalValueIncludingVat.Value)
        {
            throw CreateValidationException(
                nameof(request.SiteAllocations),
                "The allocated total cannot exceed the invoice total including VAT.");
        }

        var sitePayments = await CreateSitePaymentsAsync(
            invoice,
            request.SiteAllocations,
            cancellationToken);

        dbContext.SitePayments.RemoveRange(invoice.SitePayments);
        invoice.ReplaceSitePayments(sitePayments);
        await dbContext.SaveChangesAsync(cancellationToken);
    }

    public async Task<PagedResult<DashboardInvoiceDto>> GetDashboardInvoicesAsync(
        DashboardInvoicesQuery request,
        CancellationToken cancellationToken
    )
    {
        return await DashboardInvoices()
            .ToPagedResultAsync<Domain.Entities.Invoice, DashboardInvoiceDto, DashboardInvoicesQuery>(
                request,
                DashboardInvoicesQuery.Table,
                query => query.ProjectTo<DashboardInvoiceDto>(mapper.ConfigurationProvider),
                cancellationToken
            );
    }

    public async Task<IReadOnlyList<DashboardInvoiceProduct>> GetDashboardInvoiceProductsAsync(
        Guid invoiceId, CancellationToken cancellationToken)
    {
        var lines = await DashboardInvoices()
            .Where(invoice => invoice.Id == invoiceId)
            .Select(invoice => invoice.Lines
                .OrderBy(line => line.Position)
                .Select(line => new
                {
                    line.Position,
                    line.Code,
                    line.Description,
                    line.Quantity,
                    line.Unit,
                    line.UnitPrice,
                    line.Discount,
                    line.DiscountKind,
                    line.Amount
                })
                .ToList())
            .SingleOrDefaultAsync(cancellationToken)
            ?? throw new NotFoundException(nameof(Invoice), invoiceId.ToString());

        return lines.Select(line => new DashboardInvoiceProduct(
            line.Position,
            line.Code,
            line.Description,
            line.Quantity?.ToString(CultureInfo.InvariantCulture),
            line.Unit,
            line.UnitPrice?.ToString(CultureInfo.InvariantCulture),
            line.Discount?.ToString(CultureInfo.InvariantCulture),
            line.DiscountKind,
            line.Amount?.ToString(CultureInfo.InvariantCulture))).ToArray();
    }

    private IQueryable<Invoice> DashboardInvoices() => dbContext.Invoices
        .AsNoTracking()
        .Where(invoice => invoice.Status != InvoiceStatus.PendingReview);

    public async Task<IReadOnlyList<SiteInvoiceDto>> GetSiteInvoicesAsync(
        Guid siteId,
        string userId,
        CancellationToken cancellationToken)
    {
        var siteIsAccessible = await dbContext.Sites
            .AsNoTracking()
            .AnyAsync(
                site => site.Id == siteId && site.Users.Any(user => user.Id == userId),
                cancellationToken);

        if (!siteIsAccessible)
        {
            throw new NotFoundException(nameof(Site), siteId.ToString());
        }

        var invoices = await dbContext.Invoices
            .AsNoTracking()
            .Include(invoice => invoice.Supplier)
            .Include(invoice => invoice.SubmittedFromSite)
            .Include(invoice => invoice.SitePayments)
            .Where(invoice =>
                invoice.SubmittedFromSiteId == siteId
                || invoice.SitePayments.Any(payment => payment.SiteId == siteId))
            .OrderByDescending(invoice => invoice.Created)
            .ThenByDescending(invoice => invoice.NumberId)
            .ToListAsync(cancellationToken);

        return invoices.Select(invoice =>
        {
            var allocation = invoice.SitePayments.SingleOrDefault(payment => payment.SiteId == siteId);

            return new SiteInvoiceDto
            {
                Id = invoice.Id,
                NumberId = invoice.NumberId,
                IsComplete = invoice.IsComplete,
                SupplierId = invoice.SupplierId,
                SupplierDisplayLabel = invoice.HasReviewedDocument ? invoice.SupplierName : invoice.Supplier?.DisplayName,
                SubmittedFromSiteName = invoice.SubmittedFromSite?.Name.Value,
                InvoiceNumber = invoice.InvoiceNumber,
                Date = invoice.Date,
                Created = invoice.Created,
                TaxIdentifier = invoice.TaxIdentifier,
                Address = invoice.Address,
                Email = invoice.Email,
                PhoneNumber = invoice.PhoneNumber,
                ContactPerson = invoice.ContactPerson,
                PaymentTerm = invoice.PaymentTerm,
                TotalValueExcludingVat = invoice.TotalValueExcludingVat,
                VatRate = invoice.VatRate
                    ?? (invoice.Status != InvoiceStatus.PendingReview && !invoice.HasReviewedDocument
                        && invoice.TotalValueExcludingVat.HasValue
                        && invoice.TotalValueExcludingVat.Value > 0m
                        && invoice.Vat.HasValue
                            ? invoice.Vat.Value * 100m / invoice.TotalValueExcludingVat.Value
                            : null),
                Vat = invoice.Vat,
                TotalValueIncludingVat = invoice.TotalValueIncludingVat,
                PaymentDate = invoice.PaymentDate,
                PaymentTime = invoice.PaymentTime,
                PaymentMethod = invoice.PaymentMethod,
                SiteAllocation = allocation is null
                    ? null
                    : new SiteInvoiceAllocationDto(
                        allocation.Amount,
                        allocation.Direction.ToString())
            };
        }).ToList();
    }

    public async Task EnsureUserCanAccessInvoiceAsync(
        Guid siteId,
        Guid invoiceId,
        string userId,
        CancellationToken cancellationToken)
    {
        var canAccess = await dbContext.Invoices
            .AsNoTracking()
            .AnyAsync(
                invoice => invoice.Id == invoiceId
                    && ((invoice.SubmittedFromSiteId == siteId
                            && invoice.SubmittedFromSite!.Users.Any(user => user.Id == userId))
                        || invoice.SitePayments.Any(payment =>
                            payment.SiteId == siteId
                            && payment.Site.Users.Any(user => user.Id == userId))),
                cancellationToken);

        if (!canAccess)
        {
            throw new NotFoundException(nameof(Invoice), invoiceId.ToString());
        }
    }

    public async Task EnsureInvoiceExistsAsync(
        Guid invoiceId,
        CancellationToken cancellationToken)
    {
        if (!await DashboardInvoices().AnyAsync(invoice => invoice.Id == invoiceId, cancellationToken))
        {
            throw new NotFoundException(nameof(Invoice), invoiceId.ToString());
        }
    }

    public async Task EnsureUserCanAccessSiteAsync(
        Guid siteId,
        string userId,
        CancellationToken cancellationToken)
    {
        var canAccess = await dbContext.Sites
            .AsNoTracking()
            .AnyAsync(
                site => site.Id == siteId && site.Users.Any(user => user.Id == userId),
                cancellationToken);

        if (!canAccess)
        {
            throw new NotFoundException(nameof(Site), siteId.ToString());
        }
    }

    private async Task<SupplierInvoiceDetails> GetSupplierDetailsForUpdateAsync(
        Invoice invoice, Guid supplierId, CancellationToken cancellationToken)
    {
        if (!invoice.HasReviewedDocument)
        {
            return await GetSupplierDetailsAsync(supplierId, cancellationToken);
        }

        var supplier = await dbContext.Persons.SingleOrDefaultAsync(person => person.Id == supplierId, cancellationToken)
            ?? throw CreateValidationException(nameof(supplierId), "Supplier must exist.");
        return new SupplierInvoiceDetails(supplier, invoice.TaxIdentifier!, invoice.Address!,
            invoice.Email, invoice.PhoneNumber, invoice.ContactPerson!);
    }

    private async Task<SupplierInvoiceDetails> GetSupplierDetailsAsync(
        Guid supplierId,
        CancellationToken cancellationToken,
        string? invoiceTaxIdentifier = null,
        string? invoiceAddress = null)
    {
        var supplier = await dbContext.Persons
            .Include(person => person.Addresses)
            .ThenInclude(address => address.Municipality)
            .Include(person => person.Addresses)
            .ThenInclude(address => address.Settlement)
            .Include(person => person.Addresses)
            .ThenInclude(address => address.District)
            .Include(person => person.Addresses)
            .ThenInclude(address => address.Quarter)
            .Include(person => person.Contacts)
            .SingleOrDefaultAsync(person => person.Id == supplierId, cancellationToken);

        if (supplier is null)
        {
            throw CreateValidationException(nameof(supplierId), "Supplier must exist.");
        }

        var taxIdentifier = invoiceTaxIdentifier ?? (supplier.Type == PersonType.Company ? supplier.Eik : supplier.Egn);
        if (string.IsNullOrWhiteSpace(taxIdentifier))
        {
            var message = supplier.Type == PersonType.Company
                ? "Company is missing EIK."
                : "Individual is missing EGN.";
            throw CreateValidationException(nameof(supplierId), message);
        }

        var contactPerson = supplier.DisplayName;
        if (string.IsNullOrWhiteSpace(contactPerson))
        {
            throw CreateValidationException(nameof(supplierId), "Supplier is missing a display name.");
        }

        return new SupplierInvoiceDetails(
            supplier,
            taxIdentifier,
            invoiceAddress ?? GetRequiredAddress(supplier),
            GetOptionalContactValue(supplier, ContactType.Email),
            GetOptionalContactValue(supplier, ContactType.Phone),
            contactPerson);
    }

    private static string GetRequiredAddress(Person supplier)
    {
        var address = supplier.Addresses
            .Where(item => item.IsActive)
            .OrderByDescending(item => item.IsPrimary)
            .Select(address => new
            {
                Address = address,
                Parts = new[]
                {
                    address.Street,
                    address.Number,
                    address.Building,
                    address.Entrance,
                    address.Floor,
                    address.Apartment,
                    address.Quarter?.Name,
                    address.District?.Name,
                    address.Settlement?.Name,
                    address.Municipality?.Name,
                    address.PostalCode,
                    address.Country,
                    address.AddressDetails
                }
                    .Select(value => value?.Trim())
                    .Where(value => !string.IsNullOrWhiteSpace(value))
                    .Select(value => value!)
                    .ToArray()
            })
            .FirstOrDefault(item => item.Parts.Length > 0);

        if (address is null)
        {
            throw CreateValidationException(
                nameof(supplier.Addresses),
                "Supplier is missing an active address."
            );
        }

        return string.Join(", ", address.Parts);
    }

    private async Task<List<SitePayment>> CreateSitePaymentsAsync(
        Invoice invoice,
        IReadOnlyCollection<InvoiceSiteAllocationInput> allocations,
        CancellationToken cancellationToken)
    {
        if (allocations.Count == 0)
        {
            return [];
        }

        var siteIds = allocations.Select(allocation => allocation.SiteId).Distinct().ToList();
        var sites = await dbContext.Sites
            .Where(site => siteIds.Contains(site.Id))
            .ToDictionaryAsync(site => site.Id, cancellationToken);

        var missingSiteId = siteIds.FirstOrDefault(siteId => !sites.ContainsKey(siteId));
        if (missingSiteId != Guid.Empty)
        {
            throw CreateValidationException(
                nameof(InvoiceSiteAllocationInput.SiteId),
                $"Site {missingSiteId} must exist.");
        }

        return allocations
            .Select(allocation => SitePayment.Create(
                invoice,
                sites[allocation.SiteId],
                allocation.Amount,
                ParseDirection(allocation.Direction)))
            .ToList();
    }

    private static SitePaymentDirection ParseDirection(string direction)
    {
        if (Enum.TryParse<SitePaymentDirection>(direction, true, out var parsedDirection)
            && Enum.IsDefined(parsedDirection))
        {
            return parsedDirection;
        }

        throw CreateValidationException(
            nameof(InvoiceSiteAllocationInput.Direction),
            "Direction must be In or Out.");
    }

    private static string? GetOptionalContactValue(Person supplier, ContactType contactType)
    {
        var contact = supplier.Contacts
            .Where(item => item.IsActive && item.ContactType == contactType)
            .OrderByDescending(item => item.IsPrimary)
            .FirstOrDefault();
        var value = contact?.Value;

        return string.IsNullOrWhiteSpace(value) ? null : value.Trim();
    }

    private static DateTimeOffset ParseDateTimeOffset(string value, string parameterName)
    {
        if (!DateTimeOffset.TryParse(
                value,
                CultureInfo.InvariantCulture,
                DateTimeStyles.AllowWhiteSpaces,
                out var parsedValue))
        {
            throw CreateValidationException(parameterName, $"{parameterName} must be a valid date.");
        }

        return parsedValue;
    }

    private static DateTimeOffset? ParseOptionalDateTimeOffset(string? value, string parameterName)
    {
        if (string.IsNullOrWhiteSpace(value))
        {
            return null;
        }

        if (!DateTimeOffset.TryParse(
                value,
                CultureInfo.InvariantCulture,
                DateTimeStyles.AllowWhiteSpaces,
                out var parsedValue))
        {
            throw CreateValidationException(parameterName, $"{parameterName} must be a valid date-time.");
        }

        return parsedValue;
    }

    private static ValidationException CreateValidationException(string propertyName, string message) =>
        new(new[] { new ValidationFailure(propertyName, message) });

    private sealed record SupplierInvoiceDetails(
        Person Supplier,
        string TaxIdentifier,
        string Address,
        string? Email,
        string? PhoneNumber,
        string ContactPerson);
}
