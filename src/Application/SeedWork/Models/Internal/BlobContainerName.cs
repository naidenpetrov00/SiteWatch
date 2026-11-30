namespace Application.SeedWork.Models.Internal;

public sealed record BlobContainerName
{
    private string Value { get; }

    private BlobContainerName(string value) => Value = value;

    public static BlobContainerName Images { get; } = new("images");
    public static BlobContainerName Videos { get; } = new("videos");
    public static BlobContainerName Files { get; } = new("files");
    public static BlobContainerName Invoices { get; } = new("invoices");
    public static BlobContainerName Proposals { get; } = new("proposals");
    public static BlobContainerName InsuranceDocuments { get; } = new("insurance-documents");

    public override string ToString() => Value;
}
