namespace Infrastructure.Insurance;

internal sealed class InsuranceDocumentCleanup(Guid blobId, DateTimeOffset nextAttemptAt)
{
    public Guid BlobId { get; private set; } = blobId;
    public DateTimeOffset NextAttemptAt { get; private set; } = nextAttemptAt;
}
