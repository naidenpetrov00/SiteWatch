using Application.Insurance;
using Application.SeedWork.Models.Internal;
using Azure;
using Azure.Storage.Blobs;
using Azure.Storage.Blobs.Models;

namespace Infrastructure.Insurance;

internal sealed class InsuranceDocumentStorage(BlobServiceClient blobServiceClient) : IInsuranceDocumentStorage
{
    public async Task UploadAsync(Guid blobId, Stream stream, CancellationToken cancellationToken)
    {
        var container = Container;
        try
        {
            await container.CreateIfNotExistsAsync(PublicAccessType.None, cancellationToken: cancellationToken);
            await container.GetBlobClient(blobId.ToString("N")).UploadAsync(
                stream,
                new BlobUploadOptions
                {
                    Conditions = new BlobRequestConditions { IfNoneMatch = ETag.All },
                    HttpHeaders = new BlobHttpHeaders { ContentType = InsuranceDocumentLimits.ContentType }
                },
                cancellationToken);
        }
        catch (RequestFailedException exception)
        {
            throw new InsuranceDocumentStorageException(exception);
        }
    }

    public async Task<Stream?> OpenReadAsync(Guid blobId, CancellationToken cancellationToken)
    {
        try
        {
            var download = await Container.GetBlobClient(blobId.ToString("N"))
                .DownloadStreamingAsync(cancellationToken: cancellationToken);
            return download.Value.Content;
        }
        catch (RequestFailedException exception) when (exception.Status == 404)
        {
            return null;
        }
        catch (RequestFailedException exception)
        {
            throw new InsuranceDocumentStorageException(exception);
        }
    }

    public async Task DeleteIfExistsAsync(Guid blobId, CancellationToken cancellationToken)
    {
        await Container.GetBlobClient(blobId.ToString("N"))
            .DeleteIfExistsAsync(cancellationToken: cancellationToken);
    }

    private BlobContainerClient Container =>
        blobServiceClient.GetBlobContainerClient(BlobContainerName.InsuranceDocuments.ToString());
}
