using System.Security.Cryptography;
using System.Text;
using Application.SeedWork.Interfaces;
using Microsoft.Extensions.Logging;

namespace Application.Invoices.Commands;

public sealed class InvoiceDraftWriter(
    IInvoiceService invoices,
    IInvoiceBlobService files,
    ILogger<InvoiceDraftWriter> logger)
{
    public async Task<Guid> SaveNewAsync(
        UploadedInvoiceFile pdf, CancellationToken cancellationToken, Guid? siteId = null, string? userId = null)
    {
        var invoiceId = Guid.NewGuid();
        try
        {
            await files.UploadAsync(invoiceId, pdf, cancellationToken);
        }
        catch
        {
            await TryDeleteFileAsync(invoiceId);
            throw;
        }

        return await SaveDraftRowAsync(invoiceId, cancellationToken, true, siteId, userId);
    }

    public async Task<Guid> SaveSubmissionAsync(
        string userId, Guid key, IReadOnlyList<UploadedInvoiceFile> input,
        IInvoicePhotoRenderer? renderer, CancellationToken cancellationToken)
    {
        var identity = SHA256.HashData(Encoding.UTF8.GetBytes($"dashboard-invoice-draft/v1\n{userId}\n{key:N}"));
        var invoiceId = new Guid(identity.AsSpan(0, 16));
        var fingerprint = await FingerprintAsync(input, cancellationToken);

        var storedFingerprint = await files.GetDraftSubmissionFingerprintAsync(invoiceId, cancellationToken);
        if (storedFingerprint is null)
        {
            await using var rendered = renderer is null
                ? null
                : await renderer.RenderPdfAsync(input, cancellationToken);
            var pdf = rendered ?? input[0];
            var stored = await files.TryUploadDraftSubmissionAsync(invoiceId, pdf, fingerprint, cancellationToken);
            storedFingerprint = stored
                ? fingerprint
                : await files.GetDraftSubmissionFingerprintAsync(invoiceId, cancellationToken);
        }

        if (!string.Equals(storedFingerprint, fingerprint, StringComparison.Ordinal))
        {
            throw new InvoiceDraftSubmissionConflictException();
        }

        if (await invoices.DraftExistsAsync(invoiceId, cancellationToken))
        {
            return invoiceId;
        }

        // A concurrent retry can finish this row. Keep the shared PDF if saving the row fails.
        return await SaveDraftRowAsync(invoiceId, cancellationToken, false);
    }

    private static async Task<string> FingerprintAsync(
        IReadOnlyList<UploadedInvoiceFile> input, CancellationToken cancellationToken)
    {
        using var manifest = new MemoryStream();
        using var writer = new BinaryWriter(manifest, Encoding.UTF8, leaveOpen: true);
        writer.Write(input.Count);
        foreach (var file in input)
        {
            writer.Write(file.FileName);
            writer.Write(file.ContentType);
            writer.Write(await SHA256.HashDataAsync(file.Stream, cancellationToken));
            file.Stream.Position = 0;
        }

        writer.Flush();
        return Convert.ToHexString(SHA256.HashData(manifest.GetBuffer().AsSpan(0, (int)manifest.Length)));
    }

    private async Task<Guid> SaveDraftRowAsync(
        Guid invoiceId, CancellationToken cancellationToken, bool deleteOnFailure,
        Guid? siteId = null, string? userId = null)
    {
        try
        {
            if (siteId is { } source)
            {
                await invoices.CreateSiteDraftAsync(invoiceId, source, userId ?? throw new UnauthorizedAccessException(),
                    cancellationToken);
            }
            else
            {
                await invoices.CreateDraftAsync(invoiceId, cancellationToken);
            }
        }
        catch
        {
            var exists = await CheckDraftExistsAsync(invoiceId);
            if (exists == true)
            {
                return invoiceId;
            }

            if (exists == false && deleteOnFailure)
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

public sealed class InvoiceDraftSubmissionConflictException()
    : Exception("This submission key already belongs to a different invoice upload.");
