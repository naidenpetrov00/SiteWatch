using System.Data;
using System.Security.Cryptography;
using System.Text;
using Application.Offers.Pricing;
using Application.Proposals;
using Ardalis.GuardClauses;
using Domain.Entities;
using Domain.SeedWork.Enums;
using Infrastructure.WorkPlans;
using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;

namespace Infrastructure.Proposals;

internal sealed partial class ProposalService
{
    public Task<Guid> StartRevisionAsync(StartProposalRevisionCommand request, CancellationToken token) =>
        InFamilyAsync(request.SiteId, request.ProposalId, async () =>
        {
            var previous = await FindProposalAsync(request.SiteId, request.ProposalId, token);
            await RequireCurrentIssuedAsync(previous, token, allowRejected: true);
            var openRequest = await FindOpenRequestAsync(previous.Id, token);
            if (request.ChangeRequestId.HasValue && openRequest?.Id != request.ChangeRequestId)
            {
                throw new ProposalConflictException("The selected change request is no longer open.");
            }

            var draft = await FindDraftAsync(previous, token);
            if (draft?.PreviousProposalId is { } baseId)
            {
                if (baseId != previous.Id)
                {
                    throw new ProposalConflictException("The existing draft belongs to another base revision.");
                }

                return draft.Id;
            }

            var isNew = draft is null;
            draft ??= Proposal.CreateRevision(previous, Guid.NewGuid(), checked(previous.RevisionNumber + 1));
            if (!isNew)
            {
                draft = await LoadProposalAsync(request.SiteId, draft.Id, tracked: true, token);
            }

            var source = await offerService.LoadFinalizationOfferAsync(
                request.SiteId, previous.SourceOfferId, tracked: true, token);
            var productOrder = await dbContext.ProposalProductLines.AsNoTracking()
                .Where(line => line.ProposalId == previous.Id)
                .ToDictionaryAsync(line => line.SourceOfferProductLineId, line => line.SortOrder, token);
            var copy = source.CreateRevisionCopy(draft.Id, productOrder);
            copy.Created = copy.LastModified = clock.GetUtcNow();
            copy.CreatedBy = copy.LastModifiedBy = GetCurrentUserId();
            dbContext.Offers.Add(copy);
            await dbContext.SaveChangesAsync(token);
            draft.AttachRevisionCopy(previous, copy, request.ChangeRequestId);
            SetAuditValues(draft, isNew);
            if (isNew)
            {
                dbContext.Proposals.Add(draft);
            }

            await dbContext.SaveChangesAsync(token);
            return draft.Id;
        }, token);

    public Task LinkChangeRequestAsync(LinkProposalChangeRequestCommand request, CancellationToken token) =>
        InFamilyAsync(request.SiteId, request.ProposalId, async () =>
        {
            var draft = await FindProposalAsync(request.SiteId, request.ProposalId, token);
            var previous = await GetRevisionBaseAsync(draft, token);
            await RequireCurrentIssuedAsync(previous, token);
            var openRequest = await FindOpenRequestAsync(previous.Id, token);
            if (openRequest?.Id != request.ChangeRequestId)
            {
                throw new ProposalConflictException("Review the current open change request before linking it.");
            }

            draft.LinkChangeRequest(request.ChangeRequestId);
            SetAuditValues(draft, isNew: false);
            await dbContext.SaveChangesAsync(token);
            return true;
        }, token);

    public Task DiscardRevisionAsync(DiscardProposalRevisionCommand request, CancellationToken token) =>
        InFamilyAsync(request.SiteId, request.ProposalId, async () =>
        {
            var draft = await FindProposalAsync(request.SiteId, request.ProposalId, token);
            await DiscardDraftAsync(draft, "Administrator Discarded", token);
            await dbContext.SaveChangesAsync(token);
            return true;
        }, token);

    public Task<ProposalRevisionReviewDto> ReviewRevisionAsync(ProposalRevisionReviewQuery request, CancellationToken token) =>
        InFamilyAsync(request.SiteId, request.ProposalId, async () =>
        {
            var draft = await FindProposalAsync(request.SiteId, request.ProposalId, token);
            return await BuildRevisionReviewAsync(draft, token);
        }, token);

    private async Task<ProposalRevisionReviewDto> BuildRevisionReviewAsync(Proposal draft, CancellationToken token)
    {
        var previous = await GetRevisionBaseAsync(draft, token);
        await RequireCurrentIssuedAsync(previous, token, allowRejected: true);
        var copy = await LoadWorkingCopyAsync(draft, token);
        var openRequest = await FindOpenRequestAsync(previous.Id, token);
        var requests = await LoadRequestsAsync(previous.Id, token);
        var linkedRequest = requests.SingleOrDefault(item => item.Id == draft.ChangeRequestId);
        var latestRequest = requests.FirstOrDefault();
        var readiness = await offerService.EvaluateReadinessAsync(copy, token);
        var totals = readiness.CommercialTotals;
        var blockers = readiness.BlockingReasons.ToList();
        if (openRequest is not null && openRequest.Id != draft.ChangeRequestId)
        {
            blockers.Add("Link the current open change request to this draft before issuing.");
        }
        var commercialBlockers = blockers.Order(StringComparer.Ordinal).ToArray();

        if (!ProposalActions.IsValid(draft, ProposalActions.Today(clock.GetUtcNow())))
        {
            blockers.Add("Set Valid Until to today or a later date.");
        }

        if (string.IsNullOrWhiteSpace(draft.ChangeSummary))
        {
            blockers.Add("Save a short change summary before issuing.");
        }

        var warnings = readiness.Warnings.Order(StringComparer.Ordinal).ToArray();
        return new ProposalRevisionReviewDto(
            ReviewVersion(draft, previous, copy, openRequest, warnings), previous.RevisionNumber, previous.Status.ToString(),
            draft.ValidUntil, draft.PublicNotes, draft.PaymentTerms, draft.ChangeSummary,
            ExactCommercialTotalsDto.From(
                totals.ActivitySubtotalBeforeDiscount, totals.ActivityDiscountPercentage,
                totals.ActivityDiscountAmount, totals.ActivityTotalAfterDiscount,
                totals.ProductSubtotalBeforeDiscount, totals.ProductDiscountPercentage,
                totals.ProductDiscountAmount, totals.ProductTotalAfterDiscount, totals.CombinedOfferTotal),
            blockers.Order(StringComparer.Ordinal).ToArray(), warnings,
            linkedRequest is null ? null : ProposalChangeRequestDto.From(linkedRequest, previous.RevisionNumber),
            latestRequest is null ? null : ProposalChangeRequestDto.From(latestRequest, previous.RevisionNumber))
        {
            CommercialBlockingReasons = commercialBlockers,
            Difference = await LoadDifferenceAsync(draft, previous, token, copy, readiness)
        };
    }

    public Task<ProposalIssueReviewDto> ReviewIssueAsync(ProposalIssueReviewQuery request, CancellationToken token) =>
        InFamilyAsync(request.SiteId, request.ProposalId, async () =>
        {
            var draft = await LoadProposalAsync(request.SiteId, request.ProposalId, tracked: false, token);
            return await BuildIssueReviewAsync(draft, token);
        }, token);

    private async Task<ProposalIssueReviewDto> BuildIssueReviewAsync(Proposal draft, CancellationToken token)
    {
        if (draft.Status != ProposalStatus.Draft)
        {
            throw new ProposalConflictException("Open a saved proposal draft before reviewing it.");
        }

        var revision = draft.RevisionNumber > 1 ? await BuildRevisionReviewAsync(draft, token) : null;
        var readiness = revision is null ? await offerService.GetReadinessAsync(draft.SiteId, draft.SourceOfferId, token) : null;
        var blockers = revision?.CommercialBlockingReasons.ToList() ?? [];
        if (!await RecipientHasAccessAsync(draft, token))
        {
            blockers.Add("The Proposal recipient no longer has access to this Site.");
        }

        var review = new ProposalIssueReviewDto(string.Empty,
            revision is null ? null : ProposalActions.Today(clock.GetUtcNow()),
            new(draft.ValidUntil, draft.PublicNotes, draft.PaymentTerms, draft.ChangeSummary),
            draft.RecipientUserId, draft.RecipientDisplayName, draft.RecipientEmail,
            revision is null ? ExactCommercialTotalsDto.FormatAmount(draft.Total) : revision.CommercialTotals.Total,
            revision?.Difference?.IsPartial ?? false,
            blockers.Order(StringComparer.Ordinal).ToArray(),
            (revision?.Warnings ?? readiness?.Warnings ?? []).Order(StringComparer.Ordinal).ToArray(), revision);
        var difference = revision?.Difference;
        var orderedDifference = difference is null ? null : difference with
        {
            Positions = difference.Positions.OrderBy(position => position.CurrentId)
                .ThenBy(position => position.PositionType, StringComparer.Ordinal)
                .ThenBy(position => position.Kind, StringComparer.Ordinal)
                .ThenBy(position => position.PreviousName, StringComparer.Ordinal)
                .ThenBy(position => position.CurrentName, StringComparer.Ordinal)
                .ThenBy(position => position.PreviousTotal, StringComparer.Ordinal)
                .ThenBy(position => position.CurrentTotal, StringComparer.Ordinal)
                .ToArray()
        };
        return review with
        {
            Version = Application.WorkPlans.PurchaseComparison.Fingerprint(new
            {
                draft.Id, draft.RowVersion, SourceVersion = readiness?.ReviewVersion,
                Review = review with { Revision = revision is null ? null : revision with { Difference = orderedDifference } }
            })
        };
    }

    private Task<bool> RecipientHasAccessAsync(Proposal draft, CancellationToken token) =>
        dbContext.Sites.AnyAsync(site => site.Id == draft.SiteId &&
            site.Users.Any(person => person.Id == draft.RecipientUserId), token);

    public Task<ClientProposalDetailsDto> RequestChangesAsync(RequestProposalChangesCommand request, CancellationToken token) =>
        InFamilyAsync(request.SiteId, request.ProposalId, async () =>
        {
            var userId = GetCurrentUserId();
            var proposal = await LoadAuthorizedClientProposalAsync(
                request.SiteId, request.ProposalId, userId, tracked: true, token);
            await RequireCurrentIssuedAsync(proposal, token);
            if (await FindOpenRequestAsync(proposal.Id, token) is not null)
            {
                throw new ProposalConflictException("This revision already has an open change request.");
            }

            var name = await dbContext.Users.Where(person => person.Id == userId)
                .Select(person => person.UserName).SingleOrDefaultAsync(token);
            dbContext.ProposalChangeRequests.Add(ProposalChangeRequest.Create(
                proposal, userId, name ?? proposal.RecipientDisplayName, clock.GetUtcNow(), request.Comment));
            TouchRequestState(proposal);
            await dbContext.SaveChangesAsync(token);
            return await MapClientDetailsAsync(proposal, supersededBy: null, token);
        }, token);

    public Task<ClientProposalDetailsDto> WithdrawChangesAsync(WithdrawProposalChangesCommand request, CancellationToken token) =>
        InFamilyAsync(request.SiteId, request.ProposalId, async () =>
        {
            var userId = GetCurrentUserId();
            var proposal = await LoadAuthorizedClientProposalAsync(
                request.SiteId, request.ProposalId, userId, tracked: true, token);
            await RequireCurrentIssuedAsync(proposal, token);
            var change = await GetOpenRequestAsync(proposal, request.RequestId, token);
            change.Withdraw(userId, clock.GetUtcNow());
            TouchRequestState(proposal);
            await dbContext.SaveChangesAsync(token);
            return await MapClientDetailsAsync(proposal, supersededBy: null, token);
        }, token);

    public Task ClarifyChangesAsync(ClarifyProposalChangesCommand request, CancellationToken token) =>
        InFamilyAsync(request.SiteId, request.ProposalId, async () =>
        {
            var proposal = await FindProposalAsync(request.SiteId, request.ProposalId, token);
            await RequireCurrentIssuedAsync(proposal, token);
            var change = await GetOpenRequestAsync(proposal, request.RequestId, token);
            change.ResolveWithClarification(GetCurrentUserId(), clock.GetUtcNow(), request.Comment);
            TouchRequestState(proposal);
            await dbContext.SaveChangesAsync(token);
            return true;
        }, token);

    private void TouchRequestState(Proposal proposal)
    {
        SetAuditValues(proposal, isNew: false);
        dbContext.Entry(proposal).Property(item => item.LastModified).IsModified = true;
    }

    private async Task<T> InFamilyAsync<T>(Guid siteId, Guid proposalId, Func<Task<T>> action, CancellationToken token)
    {
        var number = await dbContext.Proposals.AsNoTracking()
            .Where(item => item.Id == proposalId && item.SiteId == siteId)
            .Select(item => (int?)item.NumberId).SingleOrDefaultAsync(token)
            ?? throw new NotFoundException(nameof(Proposal), proposalId.ToString());

        await using var transaction = await dbContext.Database.BeginTransactionAsync(IsolationLevel.Serializable, token);
        try
        {
            // All Proposal workflow writes acquire the same root lock before reading or mutating the family.
            _ = await dbContext.Proposals.FromSqlInterpolated($"""
                SELECT * FROM [Proposals] WITH (UPDLOCK, HOLDLOCK)
                WHERE [NumberId] = {number} AND [RevisionNumber] = 1 AND [SiteId] = {siteId}
                """).AsNoTracking().SingleAsync(token);
            var result = await action();
            await transaction.CommitAsync(token);
            return result;
        }
        catch (Exception exception) when (exception is DbUpdateException
            or SqlException { Number: 1205 or 1222 } or InvalidOperationException)
        {
            throw new ProposalConflictException(
                exception is InvalidOperationException
                    ? exception.Message
                    : "The Proposal changed while the operation was in progress. Reload it and try again.",
                exception);
        }
    }

    private async Task<Proposal> FindProposalAsync(Guid siteId, Guid proposalId, CancellationToken token) =>
        await dbContext.Proposals.SingleOrDefaultAsync(item => item.Id == proposalId && item.SiteId == siteId, token)
        ?? throw new NotFoundException(nameof(Proposal), proposalId.ToString());

    private IQueryable<Proposal> Family(Proposal proposal) =>
        dbContext.Proposals.Where(item => item.SiteId == proposal.SiteId && item.NumberId == proposal.NumberId);

    private Task<Proposal?> FindDraftAsync(Proposal proposal, CancellationToken token) =>
        Family(proposal).SingleOrDefaultAsync(item => item.Status == ProposalStatus.Draft, token);

    private Task<Proposal?> FindLatestIssuedAsync(Proposal proposal, CancellationToken token) =>
        Family(proposal).AsNoTracking().Where(item => item.IssuedAt != null)
            .OrderByDescending(item => item.RevisionNumber).FirstOrDefaultAsync(token);

    private async Task RequireCurrentIssuedAsync(Proposal proposal, CancellationToken token, bool allowRejected = false)
    {
        if (await GetSupersedingRevisionAsync(proposal, token) is { } newerRevision)
        {
            throw new ProposalConflictException($"Revision {proposal.RevisionNumber} was superseded by revision {newerRevision}.");
        }

        if (proposal.Status != ProposalStatus.Issued && !(allowRejected && proposal.Status == ProposalStatus.Rejected))
        {
            throw new ProposalConflictException("This Proposal revision is no longer eligible for this action.");
        }
    }

    private async Task<Proposal> GetRevisionBaseAsync(Proposal draft, CancellationToken token)
    {
        if (draft.Status != ProposalStatus.Draft || draft.PreviousProposalId is not { } baseId)
        {
            throw new ProposalConflictException("Open an active revision draft before reviewing or issuing it.");
        }

        var previous = await FindProposalAsync(draft.SiteId, baseId, token);
        if (previous.NumberId != draft.NumberId || previous.RevisionNumber + 1 != draft.RevisionNumber)
        {
            throw new ProposalConflictException("The base revision does not match this draft.");
        }

        return previous;
    }

    private async Task<Offer> LoadWorkingCopyAsync(Proposal draft, CancellationToken token)
    {
        var copy = await offerService.LoadFinalizationOfferAsync(draft.SiteId, draft.SourceOfferId, tracked: true, token);
        if (copy.RevisionProposalId != draft.Id || copy.Status != OfferStatus.Draft)
        {
            throw new ProposalConflictException("The working copy is no longer available for this draft.");
        }

        return copy;
    }

    private async Task DiscardDraftAsync(Proposal draft, string reason, CancellationToken token)
    {
        draft.DiscardRevision(reason);
        SetAuditValues(draft, isNew: false);
        if (!draft.PreviousProposalId.HasValue)
        {
            return;
        }

        var copy = await LoadWorkingCopyAsync(draft, token);
        copy.Archive();
        copy.LastModified = draft.LastModified;
        copy.LastModifiedBy = draft.LastModifiedBy;
    }

    private Task<ProposalChangeRequest?> FindOpenRequestAsync(Guid proposalId, CancellationToken token) =>
        dbContext.ProposalChangeRequests.SingleOrDefaultAsync(item =>
            item.ProposalId == proposalId && item.Status == ProposalChangeRequestStatus.Open, token);

    private async Task<ProposalChangeRequest> GetOpenRequestAsync(Proposal proposal, Guid requestId, CancellationToken token)
    {
        var request = await dbContext.ProposalChangeRequests.SingleOrDefaultAsync(item =>
            item.ProposalId == proposal.Id && item.Id == requestId, token)
            ?? throw new NotFoundException(nameof(ProposalChangeRequest), requestId.ToString());
        if (request.Status != ProposalChangeRequestStatus.Open)
        {
            throw new ProposalConflictException("The change request is already closed.");
        }

        return request;
    }

    private Task<List<ProposalChangeRequest>> LoadRequestsAsync(Guid proposalId, CancellationToken token) =>
        dbContext.ProposalChangeRequests.AsNoTracking().Where(item => item.ProposalId == proposalId)
            .OrderByDescending(item => item.RequestedAt).ThenByDescending(item => item.Id).ToListAsync(token);

    private async Task<ClientProposalDetailsDto> MapClientDetailsAsync(Proposal proposal, int? supersededBy, CancellationToken token)
    {
        var details = ClientProposalDetailsDto.From(proposal, supersededBy,
            await LoadRequestsAsync(proposal.Id, token), ProposalActions.Today(clock.GetUtcNow())) with
        {
            Breakdown = await LoadBreakdownAsync(proposal, token)
        };
        if (proposal.Status != ProposalStatus.Accepted)
        {
            return details;
        }

        var supplements = await dbContext.Set<ProposalSupplement>().AsNoTracking()
            .Where(item => item.ProposalId == proposal.Id && item.SentAt.HasValue).ToListAsync(token);
        return details with { Agreement = SupplementReadModel.Client(proposal.Total, supplements) };
    }

    private static string ReviewVersion(
        Proposal draft, Proposal previous, Offer copy, ProposalChangeRequest? request, IReadOnlyList<string> warnings)
    {
        var state = $"{draft.Id:N}:{Convert.ToHexString(draft.RowVersion)}:"
            + $"{previous.Id:N}:{Convert.ToHexString(previous.RowVersion)}:"
            + $"{copy.Id:N}:{Convert.ToHexString(copy.RowVersion)}:{request?.Id}\n"
            + string.Join("\n", warnings.Order(StringComparer.Ordinal));
        return Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(state)));
    }
}
