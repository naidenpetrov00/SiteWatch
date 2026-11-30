using Domain.Entities;
using Microsoft.EntityFrameworkCore;

namespace Application.Insurance;

public interface IInsuranceStore
{
    IQueryable<Site> Sites { get; }
    DbSet<SiteInsurancePolicy> Policies { get; }
    DbSet<SiteInsuranceRequest> Requests { get; }

    void EnqueueDocumentCleanup(Guid blobId, DateTimeOffset enqueuedAt);

    Task SaveChangesAsync(CancellationToken cancellationToken);

    // Keeps policy and site values read by a command stable through the commit.
    Task<TResult> InTransactionAsync<TResult>(
        Func<Task<TResult>> execute,
        CancellationToken cancellationToken);
}

public interface IInsuranceDocumentStorage
{
    Task UploadAsync(Guid blobId, Stream stream, CancellationToken cancellationToken);
    Task<Stream?> OpenReadAsync(Guid blobId, CancellationToken cancellationToken);
    Task DeleteIfExistsAsync(Guid blobId, CancellationToken cancellationToken);
}

public sealed class InsuranceConflictException(string message, Exception? innerException = null)
    : Exception(message, innerException)
{
}

public sealed class InsuranceDocumentStorageException(Exception innerException)
    : Exception("The insurance document storage could not be accessed.", innerException)
{
}

public sealed class InsuranceDocumentSaveException(Exception innerException)
    : Exception("The insurance document reference could not be saved.", innerException)
{
}
