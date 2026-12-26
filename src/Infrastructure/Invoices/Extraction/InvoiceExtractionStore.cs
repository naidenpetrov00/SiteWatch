using Application.Invoices.Commands;
using Domain.Entities;
using Domain.SeedWork.Enums;
using Infrastructure.Data;
using Microsoft.EntityFrameworkCore;

namespace Infrastructure.Invoices.Extraction;

internal sealed record InvoiceExtractionClaim(Guid InvoiceId, Guid LeaseId, int Attempt);

internal sealed class InvoiceExtractionStore(ApplicationDbContext dbContext, TimeProvider clock)
    : IInvoiceDraftExtractionRetry
{
    private const int MaximumAttempts = 3;
    private const string PollTag = "SiteWatch.InvoiceExtraction.Polling";
    private static readonly TimeSpan LeaseDuration = TimeSpan.FromMinutes(5);

    public async Task<InvoiceDraftExtractionRetryResult> RetryAsync(Guid invoiceId, CancellationToken cancellationToken)
    {
        var draft = ReviewDrafts().Where(invoice => invoice.Id == invoiceId);
        var count = await draft.Where(invoice => invoice.ExtractionStatus == InvoiceExtractionStatus.Failed)
            .ExecuteUpdateAsync(updates => updates
                .SetProperty(invoice => invoice.ExtractionStatus, InvoiceExtractionStatus.Pending)
                .SetProperty(invoice => invoice.ExtractionAttempts, 0)
                .SetProperty(invoice => invoice.ExtractionNextAttemptAt, (DateTimeOffset?)null)
                .SetProperty(invoice => invoice.ExtractionLeaseId, (Guid?)null)
                .SetProperty(invoice => invoice.ExtractionLeaseExpiresAt, (DateTimeOffset?)null), cancellationToken);

        if (count == 1)
        {
            return InvoiceDraftExtractionRetryResult.Accepted;
        }

        var status = await draft.Select(invoice => (InvoiceExtractionStatus?)invoice.ExtractionStatus)
            .SingleOrDefaultAsync(cancellationToken);
        return status switch
        {
            null => InvoiceDraftExtractionRetryResult.NotFound,
            InvoiceExtractionStatus.Pending or InvoiceExtractionStatus.Processing => InvoiceDraftExtractionRetryResult.Accepted,
            _ => InvoiceDraftExtractionRetryResult.Conflict
        };
    }

    public Task<int> RecoverExpiredAsync(CancellationToken cancellationToken)
    {
        var now = clock.GetUtcNow();
        return ReviewDrafts().TagWith(PollTag)
            .Where(invoice => invoice.ExtractionStatus == InvoiceExtractionStatus.Processing
                && invoice.ExtractionLeaseExpiresAt <= now)
            .ExecuteUpdateAsync(updates => updates
                .SetProperty(invoice => invoice.ExtractionStatus, invoice => invoice.ExtractionAttempts >= MaximumAttempts
                    ? InvoiceExtractionStatus.Failed
                    : InvoiceExtractionStatus.Pending)
                .SetProperty(invoice => invoice.ExtractionNextAttemptAt, (DateTimeOffset?)null)
                .SetProperty(invoice => invoice.ExtractionLeaseId, (Guid?)null)
                .SetProperty(invoice => invoice.ExtractionLeaseExpiresAt, (DateTimeOffset?)null), cancellationToken);
    }

    public async Task<InvoiceExtractionClaim?> ClaimNextAsync(CancellationToken cancellationToken)
    {
        var now = clock.GetUtcNow();
        var due = ReviewDrafts().TagWith(PollTag)
            .Where(invoice => invoice.ExtractionStatus == InvoiceExtractionStatus.Pending
                && invoice.ExtractionAttempts < MaximumAttempts
                && (invoice.ExtractionNextAttemptAt == null || invoice.ExtractionNextAttemptAt <= now));
        var candidate = await due.OrderBy(invoice => invoice.ExtractionNextAttemptAt ?? invoice.Created)
            .ThenBy(invoice => invoice.Id)
            .Select(invoice => new { invoice.Id, invoice.ExtractionAttempts })
            .FirstOrDefaultAsync(cancellationToken);
        if (candidate is null)
        {
            return null;
        }

        var leaseId = Guid.NewGuid();
        var expiresAt = clock.GetUtcNow().Add(LeaseDuration);
        var count = await due.Where(invoice => invoice.Id == candidate.Id
                && invoice.ExtractionAttempts == candidate.ExtractionAttempts)
            .ExecuteUpdateAsync(updates => updates
                .SetProperty(invoice => invoice.ExtractionStatus, InvoiceExtractionStatus.Processing)
                .SetProperty(invoice => invoice.ExtractionAttempts, invoice => invoice.ExtractionAttempts + 1)
                .SetProperty(invoice => invoice.ExtractionNextAttemptAt, (DateTimeOffset?)null)
                .SetProperty(invoice => invoice.ExtractionLeaseId, leaseId)
                .SetProperty(invoice => invoice.ExtractionLeaseExpiresAt, expiresAt), cancellationToken);

        return count == 1 ? new InvoiceExtractionClaim(candidate.Id, leaseId, candidate.ExtractionAttempts + 1) : null;
    }

    public async Task<bool> CompleteAsync(
        InvoiceExtractionClaim claim, InvoiceDraftData data, CancellationToken cancellationToken)
    {
        await using var transaction = await dbContext.Database.BeginTransactionAsync(cancellationToken);
        // The conditional update holds the invoice row for the rest of the transaction.
        var count = await FinishClaimAsync(claim, InvoiceExtractionStatus.Succeeded, null, cancellationToken);
        if (count == 0)
        {
            return false;
        }

        var draft = await dbContext.Invoices.Include(invoice => invoice.Lines)
            .SingleAsync(invoice => invoice.Id == claim.InvoiceId, cancellationToken);
        draft.ApplyDraftExtraction(data);
        await dbContext.SaveChangesAsync(cancellationToken);
        await transaction.CommitAsync(cancellationToken);
        return true;
    }

    public async Task<bool> FailAsync(
        InvoiceExtractionClaim claim, bool retryable, TimeSpan? retryAfter, CancellationToken cancellationToken)
    {
        if (!retryable || claim.Attempt >= MaximumAttempts)
        {
            return await FinishClaimAsync(claim, InvoiceExtractionStatus.Failed, null, cancellationToken) == 1;
        }

        var delay = claim.Attempt == 1 ? TimeSpan.FromMinutes(1) : TimeSpan.FromMinutes(5);
        if (retryAfter is { } providerDelay && providerDelay > delay)
        {
            delay = providerDelay;
        }

        return await FinishClaimAsync(claim, InvoiceExtractionStatus.Pending, clock.GetUtcNow().Add(delay), cancellationToken) == 1;
    }

    private IQueryable<Invoice> ReviewDrafts() => dbContext.Invoices.AsNoTracking()
        .Where(invoice => invoice.Status == InvoiceStatus.PendingReview);

    private Task<int> FinishClaimAsync(
        InvoiceExtractionClaim claim, InvoiceExtractionStatus status, DateTimeOffset? nextAttemptAt,
        CancellationToken cancellationToken)
    {
        var now = clock.GetUtcNow();
        return ReviewDrafts()
            .Where(invoice => invoice.Id == claim.InvoiceId && invoice.ExtractionStatus == InvoiceExtractionStatus.Processing
                && invoice.ExtractionLeaseId == claim.LeaseId && invoice.ExtractionLeaseExpiresAt > now)
            .ExecuteUpdateAsync(updates => updates
                .SetProperty(invoice => invoice.ExtractionStatus, status)
                .SetProperty(invoice => invoice.ExtractionNextAttemptAt, nextAttemptAt)
                .SetProperty(invoice => invoice.ExtractionLeaseId, (Guid?)null)
                .SetProperty(invoice => invoice.ExtractionLeaseExpiresAt, (DateTimeOffset?)null), cancellationToken);
    }
}
