using Application.SeedWork.Exceptions;
using Ardalis.GuardClauses;
using Domain.Entities;
using MediatR;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;

namespace Application.Insurance;

public static class InsuranceDocumentLimits
{
    public const long MaxFileSize = 100L * 1024 * 1024;
    public const long MaxRequestSize = MaxFileSize + 1024 * 1024;
    public const string ContentType = "application/pdf";
}

public sealed record UploadInsuranceDocumentCommand(
    Guid SiteId,
    Guid PolicyId,
    Stream Content,
    long ContentLength,
    string ContentType,
    string FileName) : IRequest<InsurancePolicyResponse>;

public sealed record CheckInsuranceDocumentUploadQuery(Guid SiteId, Guid PolicyId) : IRequest;

public sealed record DownloadInsuranceDocumentQuery(Guid SiteId, Guid PolicyId) : IRequest<InsuranceDocumentResponse>;

/// <summary>The original PDF and its safe download filename.</summary>
public sealed record InsuranceDocumentResponse(Stream Content, string FileName);

internal sealed class InsuranceDocumentHandler(
    IInsuranceStore store,
    IInsuranceDocumentStorage storage,
    InsuranceAccess access,
    TimeProvider clock,
    ILogger<InsuranceDocumentHandler> logger)
    : IRequestHandler<CheckInsuranceDocumentUploadQuery>,
      IRequestHandler<UploadInsuranceDocumentCommand, InsurancePolicyResponse>,
      IRequestHandler<DownloadInsuranceDocumentQuery, InsuranceDocumentResponse>
{
    public async Task Handle(CheckInsuranceDocumentUploadQuery query, CancellationToken cancellationToken)
    {
        await RequireEditablePolicyAsync(store.Policies.AsNoTracking(), query.SiteId, query.PolicyId, cancellationToken);
    }

    public async Task<InsurancePolicyResponse> Handle(
        UploadInsuranceDocumentCommand command,
        CancellationToken cancellationToken)
    {
        var policy = await RequireEditablePolicyAsync(store.Policies, command.SiteId, command.PolicyId, cancellationToken);
        var fileName = await ValidatePdfAsync(command, cancellationToken);
        var previousBlobId = policy.DocumentBlobId;
        var newBlobId = Guid.NewGuid();
        try
        {
            await storage.UploadAsync(newBlobId, command.Content, cancellationToken);
        }
        catch
        {
            await DeleteUnlessReferencedAsync(policy.Id, newBlobId);
            throw;
        }

        try
        {
            await store.InTransactionAsync(async () =>
            {
                await access.RequireSiteAsync(command.SiteId, InsuranceSiteAccess.Manage, cancellationToken);
                var now = clock.GetUtcNow();
                policy.SetDocument(newBlobId, fileName, access.UserId, now);
                // Check the tracked rowversion before inserting a cleanup task for the previous key.
                await store.SaveChangesAsync(cancellationToken);
                if (previousBlobId is Guid replacedBlobId)
                {
                    store.EnqueueDocumentCleanup(replacedBlobId, now);
                    await store.SaveChangesAsync(cancellationToken);
                }

                return true;
            }, cancellationToken);
        }
        catch (Exception exception)
        {
            var isReferenced = await DeleteUnlessReferencedAsync(policy.Id, newBlobId);
            if (!isReferenced || exception is InsuranceConflictException)
            {
                if (exception is InsuranceConflictException or NotFoundException or OperationCanceledException
                    or UnauthorizedAccessException or ForbiddenAccessException)
                {
                    throw;
                }

                throw new InsuranceDocumentSaveException(exception);
            }
        }

        return InsuranceReadModels.Policy(policy, InsuranceReadModels.Today(clock.GetUtcNow()));
    }

    public async Task<InsuranceDocumentResponse> Handle(
        DownloadInsuranceDocumentQuery query,
        CancellationToken cancellationToken)
    {
        await access.RequireSiteAsync(query.SiteId, InsuranceSiteAccess.ReadPolicy, cancellationToken);
        var policy = await ReadPolicyAsync(query, cancellationToken);
        if (policy.DocumentBlobId is Guid blobId)
        {
            var content = await storage.OpenReadAsync(blobId, cancellationToken);
            if (content is not null)
            {
                return new InsuranceDocumentResponse(content, policy.DocumentFileName!);
            }

            // A replacement can remove the old blob after this download read its key.
            await access.RequireSiteAsync(query.SiteId, InsuranceSiteAccess.ReadPolicy, cancellationToken);
            var latest = await ReadPolicyAsync(query, cancellationToken);
            if (latest.DocumentBlobId is Guid latestBlobId && latestBlobId != blobId)
            {
                content = await storage.OpenReadAsync(latestBlobId, cancellationToken);
                if (content is not null)
                {
                    return new InsuranceDocumentResponse(content, latest.DocumentFileName!);
                }
            }
        }

        throw new NotFoundException("Insurance policy document", query.PolicyId.ToString());
    }

    private Task<SiteInsurancePolicy> ReadPolicyAsync(
        DownloadInsuranceDocumentQuery query,
        CancellationToken cancellationToken) =>
        FindPolicyAsync(store.Policies.AsNoTracking(), query.SiteId, query.PolicyId, cancellationToken);

    private async Task<SiteInsurancePolicy> RequireEditablePolicyAsync(
        IQueryable<SiteInsurancePolicy> policies,
        Guid siteId,
        Guid policyId,
        CancellationToken cancellationToken)
    {
        await access.RequireSiteAsync(siteId, InsuranceSiteAccess.Manage, cancellationToken);
        var policy = await FindPolicyAsync(policies, siteId, policyId, cancellationToken);
        if (policy.VoidedAt.HasValue)
        {
            throw new InsuranceConflictException("The policy has been voided.");
        }

        return policy;
    }

    private static async Task<SiteInsurancePolicy> FindPolicyAsync(
        IQueryable<SiteInsurancePolicy> policies,
        Guid siteId,
        Guid policyId,
        CancellationToken cancellationToken) =>
        await policies.SingleOrDefaultAsync(policy => policy.SiteId == siteId && policy.Id == policyId, cancellationToken)
        ?? throw new NotFoundException(nameof(SiteInsurancePolicy), policyId.ToString());

    private static async Task<string> ValidatePdfAsync(
        UploadInsuranceDocumentCommand command,
        CancellationToken cancellationToken)
    {
        if (command.ContentLength is <= 0 or > InsuranceDocumentLimits.MaxFileSize
            || !string.Equals(command.ContentType, InsuranceDocumentLimits.ContentType, StringComparison.OrdinalIgnoreCase))
        {
            throw InsuranceValidation.Invalid("file", "Upload a non-empty PDF document.");
        }

        var header = new byte[5];
        var bytesRead = await command.Content.ReadAtLeastAsync(header, header.Length, false, cancellationToken);
        if (bytesRead != header.Length || !header.AsSpan().SequenceEqual("%PDF-"u8))
        {
            throw InsuranceValidation.Invalid("file", "The uploaded file does not have a PDF header.");
        }

        command.Content.Position = 0;
        var fileName = Path.GetFileName(command.FileName.Replace('\\', '/')).Trim();
        if (fileName.Length > SiteInsurancePolicy.MaxDocumentFileNameLength
            || !fileName.EndsWith(".pdf", StringComparison.OrdinalIgnoreCase)
            || fileName.Any(char.IsControl))
        {
            return "insurance-policy.pdf";
        }

        return fileName;
    }

    private async Task<bool> DeleteUnlessReferencedAsync(Guid policyId, Guid blobId)
    {
        // Read the row after the prior transaction has been disposed. Repeatable read waits for a pending write.
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(10));
        try
        {
            var savedBlobId = await store.InTransactionAsync(
                () => store.Policies.AsNoTracking()
                    .Where(policy => policy.Id == policyId)
                    .Select(policy => policy.DocumentBlobId)
                    .SingleOrDefaultAsync(timeout.Token),
                timeout.Token);
            if (savedBlobId == blobId)
            {
                return true;
            }
        }
        catch (Exception exception)
        {
            logger.LogWarning(exception, "Could not verify the insurance document reference for blob {BlobId}.", blobId);
            return false;
        }

        await TryDeleteAsync(blobId);
        return false;
    }

    private async Task TryDeleteAsync(Guid blobId)
    {
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(10));
        try
        {
            await storage.DeleteIfExistsAsync(blobId, timeout.Token);
        }
        catch (Exception exception)
        {
            logger.LogWarning(exception, "Could not remove the unreferenced insurance document blob {BlobId}.", blobId);
        }
    }
}
