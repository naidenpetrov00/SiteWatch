using System.Globalization;
using Application.SeedWork.Interfaces;
using Application.SeedWork.Models;
using Application.SeedWork.Models.Internal;
using Application.SeedWork.Security;
using Domain.SeedWork.Enums;
using FluentValidation;
using MediatR;

namespace Application.Invoices.Queries;

/// <summary>Identifies a PDF invoice awaiting review.</summary>
public sealed record InvoiceDraftSummary(Guid Id, int NumberId, DateTimeOffset Created)
{
    internal const string PendingReviewStatus = "pendingReview";
    public string Status => PendingReviewStatus;
    public InvoiceExtractionStatus ExtractionStatus { get; init; }
    public InvoiceDraftSourceSite? SourceSite { get; init; }
}

/// <summary>Site from which a draft was submitted.</summary>
public sealed record InvoiceDraftSourceSite(Guid Id, string Name);

/// <summary>Party information as shown on the invoice.</summary>
public sealed record InvoiceDraftParty(string? Name, string? Address, string? Eik, string? VatNumber);

/// <summary>A product line as shown on the invoice.</summary>
public sealed record InvoiceDraftLine(
    int Position, string? Code, string? Description, decimal? Quantity, string? Unit,
    decimal? UnitPrice, decimal? Discount, decimal? Amount)
{
    public string? DiscountKind { get; init; }
}

/// <summary>Exact decimal values for the review form.</summary>
public sealed record InvoiceDraftAmounts(string? TotalValueExcludingVat, string? VatRate, string? Vat, string? TotalValueIncludingVat);

/// <summary>Structured fields and the original PDF of an invoice awaiting review.</summary>
public sealed record InvoiceDraftDetails(
    Guid Id,
    int NumberId,
    DateTimeOffset Created,
    InvoiceDraftParty Supplier,
    InvoiceDraftParty Recipient,
    string? InvoiceNumber,
    DateTimeOffset? Date,
    DateTimeOffset? TaxEventDate,
    DateTimeOffset? PaymentTerm,
    string? Currency,
    decimal? TotalValueExcludingVat,
    decimal? VatRate,
    decimal? Vat,
    decimal? TotalValueIncludingVat,
    string? PaymentMethod,
    string? Iban,
    IReadOnlyList<InvoiceDraftLine> Lines)
{
    public string Status => InvoiceDraftSummary.PendingReviewStatus;
    public InvoiceExtractionStatus ExtractionStatus { get; init; }
    public InvoiceDraftSourceSite? SourceSite { get; init; }
    public string? FileName { get; init; }
    public string? FileUrl { get; init; }
    public InvoiceDraftAmounts Amounts => new(
        TotalValueExcludingVat?.ToString(CultureInfo.InvariantCulture),
        VatRate?.ToString(CultureInfo.InvariantCulture),
        Vat?.ToString(CultureInfo.InvariantCulture),
        TotalValueIncludingVat?.ToString(CultureInfo.InvariantCulture));
}

/// <summary>Pagination parameters for the invoice review list.</summary>
[Authorize(Roles = UserRoles.Administrator)]
public sealed record ListInvoiceDraftsQuery(int PageIndex, int PageSize)
    : IRequest<PagedResult<InvoiceDraftSummary>>;

public sealed class ListInvoiceDraftsQueryValidator : AbstractValidator<ListInvoiceDraftsQuery>
{
    public ListInvoiceDraftsQueryValidator()
    {
        RuleFor(query => query.PageIndex).GreaterThanOrEqualTo(0);
        RuleFor(query => query.PageSize).InclusiveBetween(1, 1000);
    }
}

[Authorize(Roles = UserRoles.Administrator)]
public sealed record GetInvoiceDraftQuery(Guid InvoiceId) : IRequest<InvoiceDraftDetails>;

[Authorize(Roles = UserRoles.Administrator)]
public sealed record DownloadInvoiceDraftFileQuery(Guid InvoiceId) : IRequest<InvoiceFileResponse>;

public sealed class InvoiceDraftQueryHandler(IInvoiceService invoices, IInvoiceBlobService files)
    : IRequestHandler<ListInvoiceDraftsQuery, PagedResult<InvoiceDraftSummary>>,
      IRequestHandler<GetInvoiceDraftQuery, InvoiceDraftDetails>,
      IRequestHandler<DownloadInvoiceDraftFileQuery, InvoiceFileResponse>
{
    public Task<PagedResult<InvoiceDraftSummary>> Handle(
        ListInvoiceDraftsQuery request, CancellationToken cancellationToken) =>
        invoices.ListDraftsAsync(request, cancellationToken);

    public async Task<InvoiceDraftDetails> Handle(
        GetInvoiceDraftQuery request, CancellationToken cancellationToken)
    {
        var draft = await invoices.GetDraftAsync(request.InvoiceId, cancellationToken);
        var file = await files.GetInfoAsync(request.InvoiceId, cancellationToken);
        return draft with { FileName = file.FileName };
    }

    public async Task<InvoiceFileResponse> Handle(
        DownloadInvoiceDraftFileQuery request, CancellationToken cancellationToken)
    {
        await invoices.EnsureDraftExistsAsync(request.InvoiceId, cancellationToken);
        return await files.DownloadAsync(request.InvoiceId, cancellationToken);
    }
}
