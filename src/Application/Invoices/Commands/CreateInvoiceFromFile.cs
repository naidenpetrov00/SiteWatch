using Application.SeedWork.Interfaces;
using Application.SeedWork.Security;
using MediatR;

namespace Application.Invoices.Commands;

[Authorize(Roles = UserRoleGroups.AdministratorOrWorker)]
public sealed record CreateInvoiceFromFileCommand(Guid SiteId, UploadedInvoiceFile File)
    : IRequest<Guid>;

public sealed class CreateInvoiceFromFileCommandHandler(
    IInvoiceService invoiceService,
    InvoiceDraftWriter writer,
    IInvoicePhotoRenderer renderer,
    IUser user)
    : IRequestHandler<CreateInvoiceFromFileCommand, Guid>
{
    public async Task<Guid> Handle(
        CreateInvoiceFromFileCommand request,
        CancellationToken cancellationToken)
    {
        var userId = user.Id ?? throw new UnauthorizedAccessException();
        await invoiceService.EnsureUserCanAccessSiteAsync(
            request.SiteId,
            userId,
            cancellationToken);

        await using var validatedFile = await InvoiceFileValidation.ValidateAndBufferAsync(
            request.File,
            cancellationToken);
        await using var rendered = validatedFile.ContentType == "application/pdf"
            ? null
            : await renderer.RenderPdfAsync([validatedFile], cancellationToken);
        return await writer.SaveNewAsync(rendered ?? validatedFile, cancellationToken, request.SiteId, userId);
    }
}
