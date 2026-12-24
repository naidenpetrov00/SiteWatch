using Application.SeedWork.Interfaces;
using Application.SeedWork.Security;
using MediatR;
using Microsoft.Extensions.Logging;

namespace Application.Invoices.Commands;

[Authorize(Roles = UserRoles.Administrator)]
public sealed record CreateInvoiceDraftCommand(UploadedInvoiceFile File) : IRequest<Guid>;

public sealed class CreateInvoiceDraftHandler(
    IInvoiceService invoices,
    IInvoiceBlobService files,
    ILogger<CreateInvoiceDraftHandler> logger)
    : IRequestHandler<CreateInvoiceDraftCommand, Guid>
{
    public async Task<Guid> Handle(CreateInvoiceDraftCommand request, CancellationToken cancellationToken)
    {
        await using var file = await InvoiceFileValidation.ValidatePdfAndBufferAsync(request.File, cancellationToken);
        var invoiceId = Guid.NewGuid();

        try
        {
            await files.UploadAsync(invoiceId, file, cancellationToken);
        }
        catch
        {
            await TryDeleteFileAsync(invoiceId);
            throw;
        }

        try
        {
            await invoices.CreateDraftAsync(invoiceId, cancellationToken);
        }
        catch
        {
            var exists = await CheckDraftExistsAsync(invoiceId);
            if (exists == true)
            {
                return invoiceId;
            }

            if (exists == false)
            {
                await TryDeleteFileAsync(invoiceId);
            }

            throw;
        }

        return invoiceId;
    }

    private async Task<bool?> CheckDraftExistsAsync(Guid invoiceId)
    {
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(10));
        try
        {
            return await invoices.DraftExistsAsync(invoiceId, timeout.Token);
        }
        catch (Exception exception)
        {
            logger.LogWarning(exception, "Could not verify the saved invoice draft {InvoiceId}.", invoiceId);
            return null;
        }
    }

    private async Task TryDeleteFileAsync(Guid invoiceId)
    {
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(10));
        try
        {
            await files.DeleteIfExistsAsync(invoiceId, timeout.Token);
        }
        catch (Exception exception)
        {
            logger.LogWarning(exception, "Could not clean up the PDF for invoice draft {InvoiceId}.", invoiceId);
        }
    }
}
