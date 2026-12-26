using Application.SeedWork.Interfaces;
using Application.SeedWork.Security;
using FluentValidation;
using FluentValidation.Results;
using MediatR;

namespace Application.Invoices.Commands;

[Authorize(Roles = UserRoles.Administrator)]
public sealed record CreateInvoiceDraftCommand(UploadedInvoiceFile File, Guid? SubmissionKey = null) : IRequest<Guid>;

[Authorize(Roles = UserRoles.Administrator)]
public sealed record CreateInvoiceDraftFromPhotosCommand(IReadOnlyList<UploadedInvoiceFile> Photos, Guid SubmissionKey)
    : IRequest<Guid>;

[Authorize(Roles = UserRoles.Administrator)]
public sealed record PreviewInvoicePhotoCommand(UploadedInvoiceFile Photo) : IRequest<byte[]>;

public sealed class CreateInvoiceDraftHandler(InvoiceDraftWriter writer, IInvoicePhotoRenderer renderer, IUser user)
    : IRequestHandler<CreateInvoiceDraftCommand, Guid>,
      IRequestHandler<CreateInvoiceDraftFromPhotosCommand, Guid>,
      IRequestHandler<PreviewInvoicePhotoCommand, byte[]>
{
    public async Task<Guid> Handle(CreateInvoiceDraftCommand request, CancellationToken cancellationToken)
    {
        await using var file = await InvoiceFileValidation.ValidatePdfAndBufferAsync(request.File, cancellationToken);
        if (request.SubmissionKey is not { } key)
        {
            return await writer.SaveNewAsync(file, cancellationToken);
        }

        return await writer.SaveSubmissionAsync(
            user.Id ?? throw new UnauthorizedAccessException(), key, [file], null, cancellationToken);
    }

    public async Task<Guid> Handle(CreateInvoiceDraftFromPhotosCommand request, CancellationToken cancellationToken)
    {
        if (request.Photos.Count is < 1 or > InvoiceFileValidation.MaxPhotos)
        {
            throw new ValidationException([new ValidationFailure("photos", "Supply between 1 and 20 photos.")]);
        }

        if (request.Photos.Sum(photo => photo.Length) > InvoiceFileValidation.MaxFileSize)
        {
            throw new ValidationException([new ValidationFailure("photos", "The photos cannot exceed 20 MB in total.")]);
        }

        var photos = new List<UploadedInvoiceFile>(request.Photos.Count);
        try
        {
            foreach (var photo in request.Photos)
            {
                photos.Add(await ValidatePhotoAsync(photo, cancellationToken));
            }

            return await writer.SaveSubmissionAsync(
                user.Id ?? throw new UnauthorizedAccessException(),
                request.SubmissionKey, photos, renderer, cancellationToken);
        }
        finally
        {
            foreach (var photo in photos)
            {
                await photo.DisposeAsync();
            }
        }
    }

    public async Task<byte[]> Handle(PreviewInvoicePhotoCommand request, CancellationToken cancellationToken)
    {
        await using var photo = await ValidatePhotoAsync(request.Photo, cancellationToken);
        return await renderer.RenderThumbnailAsync(photo, cancellationToken);
    }

    private static async Task<UploadedInvoiceFile> ValidatePhotoAsync(
        UploadedInvoiceFile photo, CancellationToken cancellationToken)
    {
        var validated = await InvoiceFileValidation.ValidateAndBufferAsync(photo, cancellationToken);
        if (validated.ContentType != "application/pdf")
        {
            return validated;
        }

        await validated.DisposeAsync();
        throw new ValidationException([new ValidationFailure("photos", "Choose supported image files.")]);
    }
}
