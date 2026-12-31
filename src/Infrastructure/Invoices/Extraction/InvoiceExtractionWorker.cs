using Application.SeedWork.Interfaces;
using Ardalis.GuardClauses;
using Azure;
using Domain.Entities;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;

namespace Infrastructure.Invoices.Extraction;

public sealed class InvoiceExtractionWorker(
    IServiceScopeFactory scopeFactory, InvoiceExtractionOptions options, TimeProvider clock,
    ILogger<InvoiceExtractionWorker> logger) : BackgroundService
{
    private static readonly TimeSpan PollInterval = TimeSpan.FromSeconds(10);
    private static readonly TimeSpan ExtractionTimeout = TimeSpan.FromMinutes(3);

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        if (options.Enabled && !options.CanSend)
        {
            logger.LogWarning("Invoice extraction is waiting for OPENAI_API_KEY.");
        }

        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                await using var scope = scopeFactory.CreateAsyncScope();
                var store = scope.ServiceProvider.GetRequiredService<InvoiceExtractionStore>();
                var recovered = await store.RecoverExpiredAsync(stoppingToken);
                if (recovered > 0)
                {
                    logger.LogInformation("Recovered {InvoiceCount} expired invoice extraction attempts.", recovered);
                }

                if (options.CanSend && await store.ClaimNextAsync(stoppingToken) is { } claim)
                {
                    await ProcessAsync(scope.ServiceProvider, store, claim, stoppingToken);
                    continue;
                }
            }
            catch (Exception exception) when (!stoppingToken.IsCancellationRequested)
            {
                logger.LogWarning("Invoice extraction worker cycle failed ({ErrorType}).", exception.GetType().Name);
            }

            await Task.Delay(PollInterval, clock, stoppingToken);
        }
    }

    private async Task ProcessAsync(
        IServiceProvider services, InvoiceExtractionStore store, InvoiceExtractionClaim claim, CancellationToken stoppingToken)
    {
        InvoiceDraftData data;
        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(stoppingToken);
        timeout.CancelAfter(ExtractionTimeout);
        try
        {
            var files = services.GetRequiredService<IInvoiceBlobService>();
            var file = await files.DownloadAsync(claim.InvoiceId, timeout.Token);
            await using var stream = file.Stream;
            var extractor = services.GetRequiredService<OpenAiInvoiceExtractor>();
            data = await extractor.ExtractAsync(file, timeout.Token);
        }
        catch (InvoiceExtractionException exception)
        {
            await RecordFailureAsync(store, claim, exception.Category, exception.Retryable, exception.RetryAfter, stoppingToken);
            return;
        }
        catch (OperationCanceledException) when (!stoppingToken.IsCancellationRequested)
        {
            await RecordFailureAsync(store, claim, "timeout", true, null, stoppingToken);
            return;
        }
        catch (NotFoundException)
        {
            await RecordFailureAsync(store, claim, "pdfMissing", false, null, stoppingToken);
            return;
        }
        catch (RequestFailedException exception)
        {
            var retryable = exception.Status is 0 or 408 or 429 or >= 500;
            await RecordFailureAsync(store, claim, $"blobHttp{exception.Status}", retryable, null, stoppingToken);
            return;
        }
        catch (Exception exception) when (exception is HttpRequestException or IOException)
        {
            await RecordFailureAsync(store, claim, "transport", true, null, stoppingToken);
            return;
        }

        if (await store.CompleteAsync(claim, data, stoppingToken))
        {
            logger.LogInformation("Invoice draft {InvoiceId} extraction succeeded.", claim.InvoiceId);
        }
    }

    private async Task RecordFailureAsync(
        InvoiceExtractionStore store, InvoiceExtractionClaim claim, string category, bool retryable,
        TimeSpan? retryAfter, CancellationToken cancellationToken)
    {
        if (await store.FailAsync(claim, retryable, retryAfter, cancellationToken))
        {
            logger.LogWarning("Invoice draft {InvoiceId} extraction attempt {Attempt} failed ({Category}).",
                claim.InvoiceId, claim.Attempt, category);
        }
    }
}
