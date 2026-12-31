using Application.Invoices.Commands;

namespace Application.SeedWork.Interfaces;

public interface IInvoicePhotoRenderer
{
    Task<UploadedInvoiceFile> RenderPdfAsync(IReadOnlyList<UploadedInvoiceFile> photos, CancellationToken cancellationToken);

    Task<byte[]> RenderThumbnailAsync(UploadedInvoiceFile photo, CancellationToken cancellationToken);
}
