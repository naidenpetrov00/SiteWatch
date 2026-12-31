using Application.Insurance;
using Infrastructure.Data;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;

namespace Infrastructure.Insurance;

public sealed class InsuranceDocumentCleanupWorker(
    IServiceScopeFactory scopeFactory,
    TimeProvider clock,
    ILogger<InsuranceDocumentCleanupWorker> logger) : BackgroundService
{
    private const int BatchSize = 32;
    private const string PendingBlobIdsPollTag =
        "SiteWatch.InsuranceDocumentCleanup.Polling.PendingBlobIds";
    private static readonly TimeSpan PollInterval = TimeSpan.FromSeconds(15);
    private static readonly TimeSpan OperationTimeout = TimeSpan.FromSeconds(15);
    private static readonly TimeSpan RetryDelay = TimeSpan.FromMinutes(1);

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var timer = new PeriodicTimer(PollInterval, clock);
        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                await ProcessBatchAsync(stoppingToken);
            }
            catch (Exception exception) when (!stoppingToken.IsCancellationRequested)
            {
                logger.LogWarning(exception, "Could not process the insurance document cleanup queue. The queue will be retried.");
            }

            await timer.WaitForNextTickAsync(stoppingToken);
        }
    }

    private async Task ProcessBatchAsync(CancellationToken cancellationToken)
    {
        await using var scope = scopeFactory.CreateAsyncScope();
        var dbContext = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
        var storage = scope.ServiceProvider.GetRequiredService<IInsuranceDocumentStorage>();
        var now = clock.GetUtcNow();
        var pendingBlobIds = await dbContext.InsuranceDocumentCleanups
            .TagWith(PendingBlobIdsPollTag)
            .Where(cleanup => cleanup.NextAttemptAt <= now)
            .OrderBy(cleanup => cleanup.NextAttemptAt)
            .ThenBy(cleanup => cleanup.BlobId)
            .Take(BatchSize)
            .Select(cleanup => cleanup.BlobId)
            .ToListAsync(cancellationToken);

        foreach (var blobId in pendingBlobIds)
        {
            var cleanup = dbContext.InsuranceDocumentCleanups.Where(item => item.BlobId == blobId);
            try
            {
                using var timeout = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
                timeout.CancelAfter(OperationTimeout);
                // Replacements allocate a fresh key, so a retired key cannot be attached again.
                if (!await dbContext.SiteInsurancePolicies.AnyAsync(
                    policy => policy.DocumentBlobId == blobId,
                    timeout.Token))
                {
                    await storage.DeleteIfExistsAsync(blobId, timeout.Token);
                    await cleanup.ExecuteDeleteAsync(timeout.Token);
                    continue;
                }
            }
            catch (Exception exception) when (!cancellationToken.IsCancellationRequested)
            {
                logger.LogWarning(exception, "Could not clean up insurance document blob {BlobId}.", blobId);
            }

            var retryAt = clock.GetUtcNow().Add(RetryDelay);
            await cleanup.ExecuteUpdateAsync(
                updates => updates.SetProperty(item => item.NextAttemptAt, retryAt),
                cancellationToken);
        }
    }
}
