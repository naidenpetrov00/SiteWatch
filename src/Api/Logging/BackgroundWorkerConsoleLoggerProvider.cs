using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Logging.Console;

namespace Api.Logging;

internal static class BackgroundWorkerConsoleLoggingExtensions
{
    private const string DatabaseCommandCategory = "Microsoft.EntityFrameworkCore.Database.Command";
    private const int CommandExecutedEventId = 20101;
    private const string LeadershipCheckTag =
        "SiteWatch.RetailerPriceCollection.Polling.LeadershipCheck";
    private const string NextItemProbeTag =
        "SiteWatch.RetailerPriceCollection.Polling.NextItemProbe";
    private const string LeadershipRenewalTag =
        "SiteWatch.RetailerPriceCollection.Polling.LeadershipRenewal";
    private const string LeadershipReleaseTag =
        "SiteWatch.RetailerPriceCollection.Polling.LeadershipRelease";
    private const string InsuranceCleanupPollTag =
        "SiteWatch.InsuranceDocumentCleanup.Polling.PendingBlobIds";
    private const string InvoiceExtractionPollTag = "SiteWatch.InvoiceExtraction.Polling";

    public static IServiceCollection FilterBackgroundWorkerCommandsFromConsole(
        this IServiceCollection services)
    {
        var consoleProvider = services.LastOrDefault(descriptor =>
            descriptor.ServiceType == typeof(ILoggerProvider)
            && descriptor.ImplementationType == typeof(ConsoleLoggerProvider));
        if (consoleProvider is null)
        {
            return services;
        }

        services.Remove(consoleProvider);
        services.AddSingleton<ConsoleLoggerProvider>();
        services.AddSingleton<ILoggerProvider, BackgroundWorkerConsoleLoggerProvider>();
        return services;
    }

    // Background worker updates can appear in the console without their query tags.
    private static bool IsRetailerLeaseUpdate(string message) =>
        message.Contains("UPDATE [r]", StringComparison.Ordinal)
        && message.Contains("SET [r].[LeaseExpiresAt] =", StringComparison.Ordinal)
        && message.Contains("FROM [RetailerPriceCollectionWorkerLeases] AS [r]", StringComparison.Ordinal)
        && message.Contains("WHERE [r].[Id] = N'retailer-price-collection' AND [r].[OwnerId] =", StringComparison.Ordinal);

    private static bool IsInvoiceExtractionRecoveryUpdate(string message) =>
        message.Contains("UPDATE [i]", StringComparison.Ordinal)
        && message.Contains("SET [i].[ExtractionStatus] = CASE", StringComparison.Ordinal)
        && message.Contains("[i].[ExtractionLeaseExpiresAt] = NULL", StringComparison.Ordinal)
        && message.Contains("FROM [Invoices] AS [i]", StringComparison.Ordinal)
        && message.Contains("[i].[ExtractionLeaseExpiresAt] <= @now", StringComparison.Ordinal);

    private sealed class BackgroundWorkerConsoleLoggerProvider(
        ConsoleLoggerProvider inner) : ILoggerProvider, ISupportExternalScope
    {
        public ILogger CreateLogger(string categoryName) =>
            new BackgroundWorkerConsoleLogger(inner.CreateLogger(categoryName), categoryName);

        public void Dispose() => inner.Dispose();

        public void SetScopeProvider(IExternalScopeProvider scopeProvider) =>
            inner.SetScopeProvider(scopeProvider);

        private sealed class BackgroundWorkerConsoleLogger(
            ILogger inner,
            string categoryName) : ILogger
        {
            public IDisposable? BeginScope<TState>(TState state)
                where TState : notnull => inner.BeginScope(state);

            public bool IsEnabled(LogLevel logLevel) => inner.IsEnabled(logLevel);

            public void Log<TState>(
                LogLevel logLevel,
                EventId eventId,
                TState state,
                Exception? exception,
                Func<TState, Exception?, string> formatter)
            {
                if (categoryName == DatabaseCommandCategory
                    && eventId.Id == CommandExecutedEventId)
                {
                    var message = formatter(state, exception);
                    if (message.Contains(LeadershipCheckTag, StringComparison.Ordinal)
                        || message.Contains(NextItemProbeTag, StringComparison.Ordinal)
                        || message.Contains(LeadershipRenewalTag, StringComparison.Ordinal)
                        || message.Contains(LeadershipReleaseTag, StringComparison.Ordinal)
                        || message.Contains(InsuranceCleanupPollTag, StringComparison.Ordinal)
                        || message.Contains(InvoiceExtractionPollTag, StringComparison.Ordinal)
                        || IsRetailerLeaseUpdate(message)
                        || IsInvoiceExtractionRecoveryUpdate(message))
                    {
                        return;
                    }
                }

                inner.Log(logLevel, eventId, state, exception, formatter);
            }
        }
    }
}
