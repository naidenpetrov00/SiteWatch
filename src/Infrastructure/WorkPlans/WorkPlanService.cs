using System.Data;
using Application.SeedWork.Exceptions;
using Application.Offers.Pricing;
using Application.SeedWork.Interfaces;
using Application.SeedWork.Security;
using Application.WorkPlans;
using Ardalis.GuardClauses;
using Domain.Entities;
using Domain.SeedWork.Enums;
using Infrastructure.Data;
using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;

namespace Infrastructure.WorkPlans;

internal sealed partial class WorkPlanService : IWorkPlanService, ISupplementService
{
    private readonly ApplicationDbContext db;
    private readonly IUser user;
    private readonly IIdentityService identity;
    private readonly TimeProvider clock;

    public WorkPlanService(ApplicationDbContext db, IUser user, IIdentityService identity, TimeProvider clock)
    {
        this.db = db;
        this.user = user;
        this.identity = identity;
        this.clock = clock;
    }

    private DbSet<WorkPlan> Plans => db.Set<WorkPlan>();
    private DbSet<WorkPlanProgress> Progress => db.Set<WorkPlanProgress>();
    private DbSet<WorkPurchaseList> Lists => db.Set<WorkPurchaseList>();
    private DbSet<WorkPurchaseLine> Lines => db.Set<WorkPurchaseLine>();
    private DbSet<ProposalSupplement> Supplements => db.Set<ProposalSupplement>();
    private string UserId => user.Id ?? throw new ForbiddenAccessException();

    public async Task<IReadOnlyList<WorkPlanSummary>> ListAsync(Guid? siteId, CancellationToken token)
    {
        if (siteId.HasValue)
        {
            await RequireAdminAsync();
            if (!await db.Sites.AnyAsync(site => site.Id == siteId.Value, token))
            {
                throw new NotFoundException(nameof(Site), siteId.Value.ToString());
            }
        }
        else if (!await identity.IsInRoleAsync(UserId, UserRoles.Worker))
        {
            throw new ForbiddenAccessException();
        }

        var userId = UserId;
        var accepted = db.Proposals.AsNoTracking().Where(p => p.Status == ProposalStatus.Accepted);
        accepted = siteId.HasValue
            ? accepted.Where(p => p.SiteId == siteId.Value)
            : accepted.Where(p => p.Site.Users.Any(member => member.Id == userId)
                && Plans.Any(plan => plan.ProposalId == p.Id && plan.AssigneeId == userId));

        await using var transaction = await db.Database.BeginTransactionAsync(IsolationLevel.RepeatableRead, token);
        var rows = await (from proposal in accepted
            join plan in Plans.AsNoTracking() on proposal.Id equals plan.ProposalId into plans
            from plan in plans.DefaultIfEmpty()
            orderby proposal.RespondedAt descending, proposal.Id
            select new
            {
                proposal.SiteId, proposal.SiteName, ProposalId = proposal.Id, proposal.NumberId,
                proposal.RevisionNumber, proposal.Total, proposal.CurrencyCode,
                Initialized = plan != null,
                Started = plan != null && plan.StartedAt != null,
                Activities = proposal.Activities.SelectMany(activity => activity.Sections).Count()
                    + proposal.ManualItems.Count(item => item.Kind == OfferManualItemKind.Activity)
            }).ToListAsync(token);

        var ids = rows.Select(row => row.ProposalId).ToArray();
        var approved = await Supplements.AsNoTracking().Where(item =>
            ids.Contains(item.ProposalId) && item.Status == SupplementStatus.Approved).ToListAsync(token);
        var byProposal = approved.ToLookup(item => item.ProposalId);
        var changes = approved.SelectMany(item => SupplementReadModel.Changes(item)
            .Select(change => (item.ProposalId, Change: change))).ToLookup(item => item.ProposalId, item => item.Change);
        var completed = await Progress.AsNoTracking().Where(row => ids.Contains(row.ProposalId) && row.Percent == 100)
            .Select(row => new { row.ProposalId, row.ActivityRowId }).ToListAsync(token);
        await transaction.CommitAsync(token);
        var completedRows = completed.ToLookup(row => row.ProposalId, row => row.ActivityRowId);

        return rows.Select(row =>
        {
            var scope = changes[row.ProposalId];
            var removed = scope.Where(change => change.Action == "Remove" && change.Before!.Kind == "Activity")
                .Select(change => change.Before!.Id).ToHashSet();
            var count = row.Activities + scope.Count(change => change.Action == "Add" && change.After!.Kind == "Activity")
                - removed.Count;
            var done = completedRows[row.ProposalId].Count(id => !removed.Contains(id));
            return new WorkPlanSummary(row.SiteId, row.SiteName, row.ProposalId, row.NumberId, row.RevisionNumber,
                siteId.HasValue ? ExactCommercialTotalsDto.FormatAmount(row.Total) : null, row.CurrencyCode,
                Status(row.Started, count, done), row.Initialized)
            {
                Agreement = siteId.HasValue ? SupplementReadModel.Totals(row.Total, byProposal[row.ProposalId]) : null
            };
        }).ToList();
    }

    public async Task<WorkPlanDetails> GetAsync(Guid siteId, Guid proposalId, CancellationToken token)
    {
        // Keep the version, progress and purchase lists in one consistent read.
        await using var transaction = await db.Database.BeginTransactionAsync(IsolationLevel.RepeatableRead, token);
        var plan = await LoadAsync(siteId, proposalId, false, token);
        var isAdmin = await RequireExecutionAccessAsync(plan, token);
        var progress = await Progress.AsNoTracking().Where(row => row.ProposalId == proposalId)
            .ToDictionaryAsync(row => row.ActivityRowId, token);
        var supplements = await ReadSupplementsAsync(proposalId, token);
        var scope = SupplementReadModel.Scope(plan.Proposal, supplements);
        var pendingRemovals = supplements.Where(item => item.Status == SupplementStatus.Pending)
            .SelectMany(SupplementReadModel.Changes).Where(change => change.Action == "Remove")
            .Select(change => change.Before!).ToList();
        var activities = scope.Activities(progress, pendingRemovals.Select(row => row.Id).ToHashSet());
        var pendingMaterials = pendingRemovals.Where(row => row.MaterialId.HasValue)
            .Select(row => row.MaterialId!.Value).ToHashSet();
        var lists = isAdmin ? await ReadListsAsync(proposalId, token, scope, pendingMaterials) : null;
        var assigneeName = plan.AssigneeId is null ? null : await identity.GetUserNameAsync(plan.AssigneeId);
        await transaction.CommitAsync(token);

        var proposal = plan.Proposal;
        return new WorkPlanDetails(
            new WorkPlanSummary(siteId, proposal.SiteName, proposalId, proposal.NumberId,
                proposal.RevisionNumber, isAdmin ? ExactCommercialTotalsDto.FormatAmount(proposal.Total) : null, proposal.CurrencyCode,
                Status(plan.StartedAt.HasValue, activities.Count, activities.Count(row => row.Percent == 100)), true)
            {
                Agreement = isAdmin ? SupplementReadModel.Totals(proposal.Total, supplements) : null
            },
            plan.Version, plan.AssigneeId, assigneeName, plan.StartedAt, plan.StartedBy,
            scope.HasActiveActivities && plan.StartedAt is null && plan.AssigneeId == UserId, plan.StartedAt.HasValue,
            activities, lists is null ? null : WithPurchaseCoverage(scope.Materials(), lists, pendingMaterials), lists)
        {
            RemovedActivities = scope.RemovedActivities(progress),
            SupplementTargets = isAdmin ? scope.Active.ToList() : null,
            PurchaseTotals = lists is null ? null : PurchaseComparison.Summarize(lists)
        };
    }

    public async Task<bool> OpenAsync(Guid siteId, Guid proposalId, CancellationToken token)
    {
        await RequireAdminAsync();

        return await WriteAsync(async () =>
        {
            var proposal = await db.Proposals.FromSqlInterpolated($"""
                SELECT * FROM [Proposals] WITH (UPDLOCK, HOLDLOCK)
                WHERE [Id] = {proposalId} AND [SiteId] = {siteId}
                """).AsNoTracking().SingleOrDefaultAsync(token)
                ?? throw new NotFoundException(nameof(Proposal), proposalId.ToString());

            if (proposal.Status != ProposalStatus.Accepted)
            {
                throw new WorkPlanConflictException("The Proposal must be accepted before opening its Work Plan.");
            }

            if (await Plans.AnyAsync(plan => plan.ProposalId == proposalId, token))
            {
                return false;
            }

            Plans.Add(WorkPlan.Create(proposal));
            return true;
        }, token);
    }

    public async Task AssignAsync(Guid siteId, Guid proposalId, AssignWorkRequest request, CancellationToken token)
    {
        await RequireAdminAsync();
        if (string.IsNullOrWhiteSpace(request.AssigneeId) || request.AssigneeId.Length > 450)
        {
            throw Invalid("assigneeId", "Select an administrator or a Worker with Site access.");
        }

        await UpdateAsync(siteId, proposalId, request.Version, async plan =>
        {
            var id = request.AssigneeId;
            var admin = await identity.IsInRoleAsync(id, UserRoles.Administrator);
            if (!admin && (!await identity.IsInRoleAsync(id, UserRoles.Worker)
                || !await HasSiteAccessAsync(siteId, id, token)))
            {
                throw Invalid("assigneeId", "Select an administrator or a Worker with Site access.");
            }

            plan.Assign(id);
        }, token);
    }

    public Task StartAsync(Guid siteId, Guid proposalId, StartWorkRequest request, CancellationToken token) =>
        UpdateAsync(siteId, proposalId, request.Version, async plan =>
        {
            await RequireExecutionAccessAsync(plan, token);
            if (plan.AssigneeId != UserId)
            {
                throw new ForbiddenAccessException();
            }

            var scope = SupplementReadModel.Scope(plan.Proposal, await ReadSupplementsAsync(proposalId, token));
            if (!scope.HasActiveActivities)
            {
                throw new WorkPlanConflictException("Add an active activity before starting work.");
            }

            plan.Start(UserId, clock.GetUtcNow());
        }, token);

    public Task ProgressAsync(
        Guid siteId, Guid proposalId, Guid rowId, UpdateWorkProgressRequest request, CancellationToken token) =>
        UpdateAsync(siteId, proposalId, version: null, async plan =>
        {
            await RequireExecutionAccessAsync(plan, token);
            if (!plan.StartedAt.HasValue)
            {
                throw new WorkPlanConflictException("Start work before updating progress.");
            }

            if (request.Percent is < 0 or > 100 || request.Note?.Length > 1000)
            {
                throw Invalid("progress", "Enter a percentage from 0 to 100 and a note of at most 1,000 characters.");
            }

            var scope = SupplementReadModel.Scope(plan.Proposal, await ReadSupplementsAsync(proposalId, token));
            if (!scope.Active.Any(row => row.Kind == "Activity" && row.Id == rowId))
            {
                if (scope.IsRemovedActivity(rowId))
                {
                    throw new WorkPlanConflictException("This activity was removed by an approved supplement.");
                }

                throw new NotFoundException(nameof(WorkPlanProgress), rowId.ToString());
            }

            var progress = await Progress.FindAsync([proposalId, rowId], token);
            if (request.ExpectedPercent != (progress?.Percent ?? 0)
                || request.ExpectedNote != progress?.Note
                || request.ExpectedUpdatedAt != progress?.UpdatedAt)
            {
                throw new WorkPlanConflictException(
                    "This activity's progress changed. Review the saved progress and discard the old edit before saving again.");
            }

            if (progress is null)
            {
                progress = WorkPlanProgress.Create(proposalId, rowId);
                Progress.Add(progress);
            }

            progress.Update(request.Percent, request.Note?.Trim(), UserId, clock.GetUtcNow());
            plan.MarkChanged();
        }, token);

    private async Task UpdateAsync(
        Guid siteId, Guid proposalId, Guid? version, Func<WorkPlan, Task> update, CancellationToken token)
    {
        await WriteAsync(async () =>
        {
            var plan = await LoadAsync(siteId, proposalId, true, token);
            if (version.HasValue && version.Value != plan.Version)
            {
                // Check access before returning information about the plan's state.
                await RequireExecutionAccessAsync(plan, token);
                throw Changed();
            }

            await update(plan);
            return true;
        }, token);
    }

    private async Task<T> WriteAsync<T>(Func<Task<T>> update, CancellationToken token)
    {
        await using var transaction = await db.Database.BeginTransactionAsync(IsolationLevel.Serializable, token);
        try
        {
            var result = await update();
            await db.SaveChangesAsync(token);
            await transaction.CommitAsync(token);
            return result;
        }
        catch (Exception exception) when (exception is DbUpdateException or SqlException { Number: 1205 or 1222 })
        {
            throw Changed(exception);
        }
    }

    private async Task<WorkPlan> LoadAsync(Guid siteId, Guid proposalId, bool tracked, CancellationToken token)
    {
        if (tracked)
        {
            // Serialize purchase, execution and supplement writes on the same row.
            _ = await Plans.FromSqlInterpolated($"""
                SELECT [plan].* FROM [WorkPlans] AS [plan] WITH (XLOCK, HOLDLOCK)
                WHERE [plan].[ProposalId] = {proposalId}
                    AND EXISTS (SELECT 1 FROM [Proposals] WHERE [Id] = {proposalId} AND [SiteId] = {siteId})
                """).AsNoTracking().SingleOrDefaultAsync(token)
                ?? throw new NotFoundException(nameof(WorkPlan), proposalId.ToString());
        }

        var query = Plans
            .Include(plan => plan.Proposal).ThenInclude(proposal => proposal.Activities).ThenInclude(activity => activity.Sections)
            .Include(plan => plan.Proposal).ThenInclude(proposal => proposal.ManualItems)
            .Include(plan => plan.Proposal).ThenInclude(proposal => proposal.ProductLines)
            .AsSplitQuery();

        return await (tracked ? query : query.AsNoTracking()).SingleOrDefaultAsync(plan =>
                plan.ProposalId == proposalId && plan.Proposal.SiteId == siteId
                && plan.Proposal.Status == ProposalStatus.Accepted, token)
            ?? throw new NotFoundException(nameof(WorkPlan), proposalId.ToString());
    }

    private async Task RequireAdminAsync()
    {
        if (!await identity.IsInRoleAsync(UserId, UserRoles.Administrator))
        {
            throw new ForbiddenAccessException();
        }
    }

    private async Task<bool> RequireExecutionAccessAsync(WorkPlan plan, CancellationToken token)
    {
        if (await identity.IsInRoleAsync(UserId, UserRoles.Administrator))
        {
            return true;
        }

        if (plan.AssigneeId != UserId || !await identity.IsInRoleAsync(UserId, UserRoles.Worker)
            || !await HasSiteAccessAsync(plan.Proposal.SiteId, UserId, token))
        {
            throw new NotFoundException(nameof(WorkPlan), plan.ProposalId.ToString());
        }

        return false;
    }

    private Task<bool> HasSiteAccessAsync(Guid siteId, string userId, CancellationToken token) =>
        db.Sites.AnyAsync(site => site.Id == siteId && site.Users.Any(member => member.Id == userId), token);

    private static string Status(bool started, int activities, int completed) =>
        activities == 0 ? "No Active Work" : !started ? "Not Started" : completed == activities ? "Completed" : "In Progress";

    private static FluentValidation.ValidationException Invalid(string property, string message) =>
        new([new FluentValidation.Results.ValidationFailure(property, message)]);

    private static WorkPlanConflictException Changed(Exception? inner = null) =>
        new("The Work Plan changed. Reload it and review your changes again.", inner);
}
