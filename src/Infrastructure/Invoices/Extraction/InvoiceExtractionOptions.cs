namespace Infrastructure.Invoices.Extraction;

public sealed class InvoiceExtractionOptions(bool enabled, string? apiKey)
{
    public bool Enabled { get; } = enabled;
    internal string? ApiKey { get; } = string.IsNullOrWhiteSpace(apiKey) ? null : apiKey.Trim();
    internal bool CanSend => Enabled && ApiKey is not null;
}
