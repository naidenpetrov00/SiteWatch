using System.Data;
using Application.Insurance;
using Domain.Entities;
using Infrastructure.Data;
using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;

namespace Infrastructure.Insurance;

internal sealed class InsuranceStore(ApplicationDbContext dbContext) : IInsuranceStore
{
    internal const string ResultPolicyIndex = "UX_SiteInsuranceRequests_ResultPolicyId";

    public IQueryable<Site> Sites => dbContext.Sites;
    public DbSet<SiteInsurancePolicy> Policies => dbContext.SiteInsurancePolicies;
    public DbSet<SiteInsuranceRequest> Requests => dbContext.SiteInsuranceRequests;

    public void EnqueueDocumentCleanup(Guid blobId, DateTimeOffset enqueuedAt) =>
        dbContext.InsuranceDocumentCleanups.Add(new InsuranceDocumentCleanup(blobId, enqueuedAt));

    public async Task SaveChangesAsync(CancellationToken cancellationToken)
    {
        await dbContext.SaveChangesAsync(cancellationToken);
    }

    public async Task<TResult> InTransactionAsync<TResult>(
        Func<Task<TResult>> execute,
        CancellationToken cancellationToken)
    {
        try
        {
            await using var transaction = await dbContext.Database.BeginTransactionAsync(
                IsolationLevel.RepeatableRead,
                cancellationToken);
            var result = await execute();
            await transaction.CommitAsync(cancellationToken);
            return result;
        }
        catch (DbUpdateConcurrencyException exception)
        {
            throw new InsuranceConflictException("The insurance record changed. Reload it before retrying.", exception);
        }
        catch (DbUpdateException exception) when (exception.InnerException is SqlException sql && IsResultPolicyConflict(sql))
        {
            throw new InsuranceConflictException("The policy already closed another request.", exception);
        }
        catch (DbUpdateException exception) when (exception.InnerException is SqlException sql && IsLockConflict(sql))
        {
            throw new InsuranceConflictException("The insurance record is being changed. Reload it before retrying.", exception);
        }
        catch (SqlException exception) when (IsLockConflict(exception))
        {
            throw new InsuranceConflictException("The insurance record is being changed. Reload it before retrying.", exception);
        }
    }

    private static bool IsResultPolicyConflict(SqlException exception) =>
        (exception.Number is 2601 or 2627) && exception.Message.Contains(ResultPolicyIndex, StringComparison.Ordinal);

    private static bool IsLockConflict(SqlException exception) => exception.Number is 1205 or 1222;
}
