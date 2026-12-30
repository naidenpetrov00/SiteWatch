using Application.SeedWork.Exceptions;
using Application.SeedWork.Interfaces;
using Application.SeedWork.Models.Internal;
using Application.SeedWork.Security;
using MediatR;

namespace Application.Invoices.Queries;

/// <summary>A saved invoice product line with exact decimal values.</summary>
public sealed record DashboardInvoiceProduct(
    int Position,
    string? Code,
    string? Description,
    string? Quantity,
    string? Unit,
    string? UnitPrice,
    string? Discount,
    string? DiscountKind,
    string? Amount);

[Authorize(Roles = UserRoles.Administrator)]
public sealed record GetDashboardInvoiceProductsQuery(Guid InvoiceId)
    : IRequest<IReadOnlyList<DashboardInvoiceProduct>>;

[Authorize(Roles = UserRoles.Administrator)]
public sealed record DownloadDashboardInvoiceDocumentQuery(Guid InvoiceId) : IRequest<InvoiceFileResponse>;

public sealed class DashboardInvoiceDetailsQueryHandler(IInvoiceService invoices, IInvoiceBlobService files)
    : IRequestHandler<GetDashboardInvoiceProductsQuery, IReadOnlyList<DashboardInvoiceProduct>>,
      IRequestHandler<DownloadDashboardInvoiceDocumentQuery, InvoiceFileResponse>
{
    public Task<IReadOnlyList<DashboardInvoiceProduct>> Handle(
        GetDashboardInvoiceProductsQuery request, CancellationToken cancellationToken) =>
        invoices.GetDashboardInvoiceProductsAsync(request.InvoiceId, cancellationToken);

    public async Task<InvoiceFileResponse> Handle(
        DownloadDashboardInvoiceDocumentQuery request, CancellationToken cancellationToken)
    {
        await invoices.EnsureInvoiceExistsAsync(request.InvoiceId, cancellationToken);
        var file = await files.DownloadAsync(request.InvoiceId, cancellationToken);

        if (file.ContentType is "application/pdf" or "image/jpeg" or "image/png")
        {
            return file;
        }

        await file.Stream.DisposeAsync();
        throw new NotFoundException("Invoice document", request.InvoiceId.ToString());
    }
}
