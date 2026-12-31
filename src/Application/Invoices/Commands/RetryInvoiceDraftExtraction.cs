using Application.SeedWork.Security;
using MediatR;

namespace Application.Invoices.Commands;

[Authorize(Roles = UserRoles.Administrator)]
public sealed record RetryInvoiceDraftExtractionCommand(Guid InvoiceId) : IRequest<InvoiceDraftExtractionRetryResult>;

public enum InvoiceDraftExtractionRetryResult
{
    Accepted,
    NotFound,
    Conflict
}

public interface IInvoiceDraftExtractionRetry
{
    Task<InvoiceDraftExtractionRetryResult> RetryAsync(Guid invoiceId, CancellationToken cancellationToken);
}

public sealed class RetryInvoiceDraftExtractionHandler(IInvoiceDraftExtractionRetry extraction)
    : IRequestHandler<RetryInvoiceDraftExtractionCommand, InvoiceDraftExtractionRetryResult>
{
    public Task<InvoiceDraftExtractionRetryResult> Handle(
        RetryInvoiceDraftExtractionCommand request, CancellationToken cancellationToken) =>
        extraction.RetryAsync(request.InvoiceId, cancellationToken);
}
