using System.Data;
using System.Net.Mail;
using Application.Offers.Pricing;
using Application.Proposals;
using Application.SeedWork.Exceptions;
using Application.SeedWork.Interfaces;
using Application.SeedWork.Security;
using Ardalis.GuardClauses;
using Domain.Entities;
using Domain.SeedWork.Enums;
using Infrastructure.Data;
using Infrastructure.Offers.Services;
using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;

namespace Infrastructure.Proposals;

internal sealed partial class ProposalService : IProposalService
{
    private readonly ApplicationDbContext dbContext;
    private readonly IUser user;
    private readonly IIdentityService identityService;
    private readonly ProposalPdfRenderer pdfRenderer;
    private readonly ProposalDocumentBlobStorage documentStorage;
    private readonly ILogger<ProposalService> logger;
    private readonly OfferService offerService;
    private readonly TimeProvider clock;

    public ProposalService(
        ApplicationDbContext dbContext,
        IUser user,
        IIdentityService identityService,
        ProposalPdfRenderer pdfRenderer,
        ProposalDocumentBlobStorage documentStorage,
        ILogger<ProposalService> logger,
        OfferService offerService,
        TimeProvider clock)
    {
        this.dbContext = dbContext;
        this.user = user;
        this.identityService = identityService;
        this.pdfRenderer = pdfRenderer;
        this.documentStorage = documentStorage;
        this.logger = logger;
        this.offerService = offerService;
        this.clock = clock;
    }

    public Task<Guid> CreateAsync(Guid siteId, Guid offerId, CancellationToken cancellationToken) =>
        CreateAsync(new CreateProposalCommand(siteId, offerId), cancellationToken);

    public async Task<Guid> CreateAsync(CreateProposalCommand request, CancellationToken cancellationToken)
    {
        var (siteId, offerId, recipientVersion, fields) = request;
        await using var transaction = await dbContext.Database.BeginTransactionAsync(
            IsolationLevel.Serializable,
            cancellationToken);

        var offer = await dbContext.Offers
            .Include(item => item.Site)
            .ThenInclude(site => site.PrimaryClientUser)
            .Include(item => item.ManualItems)
            .Include(item => item.Activities)
            .ThenInclude(activity => activity.Sections)
            .Include(item => item.ProductLines)
            .ThenInclude(line => line.PriceSelection)
            .Include(item => item.ProductLines)
            .ThenInclude(line => line.OfferProductRequirement)
            .AsSplitQuery()
            .SingleOrDefaultAsync(
                item => item.Id == offerId && item.SiteId == siteId,
                cancellationToken)
            ?? throw new NotFoundException(nameof(Offer), offerId.ToString());

        if (offer.RevisionProposalId.HasValue)
        {
            throw new ProposalConflictException("Issue this working copy through its Proposal revision draft.");
        }

        var existingId = await dbContext.Proposals.AsNoTracking()
            .Where(item => item.SiteId == siteId && item.SourceOfferId == offerId && item.RevisionNumber == 1)
            .Select(item => (Guid?)item.Id).SingleOrDefaultAsync(cancellationToken);
        if (existingId.HasValue && recipientVersion is not null)
        {
            await transaction.CommitAsync(cancellationToken);
            return existingId.Value;
        }

        if (offer.Status != OfferStatus.Finalized)
        {
            throw new ProposalConflictException(
                "A Proposal can only be created from a finalized Offer.");
        }
        if (existingId.HasValue)
        {
            throw new ProposalConflictException("Use Proposal History to continue this Proposal series.");
        }

        var recipient = offer.Site.PrimaryClientUser
            ?? throw new ProposalConflictException(
                "Select a Primary Client Recipient for the Site before creating a Proposal.");
        if (recipientVersion is not null &&
            (recipientVersion != ProposalRecipientReview.From(recipient)?.Version ||
             !await dbContext.Sites.AnyAsync(site => site.Id == siteId &&
                 site.Users.Any(person => person.Id == recipient.Id), cancellationToken)))
        {
            throw new ProposalConflictException("The primary client recipient changed. Review the current recipient before creating a Proposal.");
        }
        if (fields is not null && (string.IsNullOrEmpty(recipientVersion) || fields.GetBlockingReasons().Any()))
        {
            throw new ProposalConflictException("Confirm the recipient and complete the Proposal review fields before creating the draft.");
        }

        Proposal proposal;
        try
        {
            proposal = Proposal.Create(offer, recipient, revisionNumber: 1);
            if (fields is not null)
            {
                proposal.UpdateMetadata(fields.ValidUntil, fields.PublicNotes, fields.PaymentTerms);
            }
        }
        catch (Exception exception) when (
            exception is InvalidOperationException
                or ArgumentException
                or OverflowException)
        {
            throw new ProposalConflictException(exception.Message, exception);
        }

        SetAuditValues(proposal, isNew: true);
        dbContext.Proposals.Add(proposal);
        try
        {
            await dbContext.SaveChangesAsync(cancellationToken);
            await transaction.CommitAsync(cancellationToken);
        }
        catch (Exception exception) when (exception is DbUpdateException or SqlException { Number: 1205 or 1222 })
        {
            throw new ProposalConflictException(
                "The Proposal revision could not be created because its source changed.",
                exception);
        }

        return proposal.Id;
    }

    public Task UpdateMetadataAsync(UpdateProposalMetadataCommand request, CancellationToken cancellationToken) =>
        InFamilyAsync(request.SiteId, request.ProposalId, async () =>
        {
            var proposal = await FindProposalAsync(request.SiteId, request.ProposalId, cancellationToken);
            proposal.UpdateMetadata(request.ValidUntil, request.PublicNotes, request.PaymentTerms);
            proposal.UpdateChangeSummary(request.ChangeSummary);
            SetAuditValues(proposal, isNew: false);
            await dbContext.SaveChangesAsync(cancellationToken);
            return true;
        }, cancellationToken);

    public async Task IssueAsync(IssueProposalCommand request, CancellationToken cancellationToken)
    {
        StoredProposalDocument? stored = null;
        try
        {
            await InFamilyAsync(request.SiteId, request.ProposalId, async () =>
            {
                var proposal = await LoadProposalAsync(request.SiteId, request.ProposalId, tracked: true, cancellationToken);
                var issuedAt = clock.GetUtcNow();
                var issuedBy = GetCurrentUserId();
                if (request.Fields is { } fields)
                {
                    var review = await BuildIssueReviewAsync(proposal, cancellationToken);
                    if (!string.Equals(request.ReviewVersion, review.Version, StringComparison.Ordinal))
                    {
                        throw new ProposalConflictException("The saved proposal or issuing conditions changed. Review them again.");
                    }

                    if (review.BlockingReasons.Count > 0)
                    {
                        throw new ProposalConflictException(string.Join(" ", review.BlockingReasons));
                    }

                    var fieldErrors = new InitialProposalFields(fields.ValidUntil, fields.PublicNotes, fields.PaymentTerms)
                        .GetBlockingReasons().ToList();
                    if (proposal.RevisionNumber > 1 && (string.IsNullOrWhiteSpace(fields.ChangeSummary)
                        || fields.ChangeSummary.Trim().Length > Proposal.MaxChangeSummaryLength))
                    {
                        fieldErrors.Add("Enter a change summary of up to 500 characters.");
                    }
                    if (fieldErrors.Count > 0)
                    {
                        throw new ProposalConflictException(string.Join(" ", fieldErrors));
                    }

                    proposal.UpdateMetadata(fields.ValidUntil, fields.PublicNotes, fields.PaymentTerms);
                    proposal.UpdateChangeSummary(fields.ChangeSummary);
                }

                ProposalChangeRequest? openRequest = null;
                if (proposal.RevisionNumber > 1)
                {
                    var previous = await GetRevisionBaseAsync(proposal, cancellationToken);
                    await RequireCurrentIssuedAsync(previous, cancellationToken, allowRejected: true);
                    var copy = await LoadWorkingCopyAsync(proposal, cancellationToken);
                    openRequest = await FindOpenRequestAsync(previous.Id, cancellationToken);
                    if (openRequest is not null && openRequest.Id != proposal.ChangeRequestId)
                    {
                        throw new ProposalConflictException(
                            "Link the current open change request and review the revision again before issuing.");
                    }

                    var readiness = await offerService.EvaluateReadinessAsync(copy, cancellationToken);
                    if (request.Fields is null && !string.Equals(request.ReviewVersion,
                            ReviewVersion(proposal, previous, copy, openRequest, readiness.Warnings), StringComparison.Ordinal)
                        && (request.ReviewVersion is null || request.ReviewVersion !=
                            (await BuildIssueReviewAsync(proposal, cancellationToken)).Version))
                    {
                        throw new ProposalConflictException("The revision, pricing warnings or request changed. Review it again before issuing.");
                    }

                    if (!ProposalActions.IsValid(proposal, ProposalActions.Today(issuedAt)))
                    {
                        throw new ProposalConflictException("Set Valid Until to today or a later date.");
                    }

                    if (!readiness.CanFinalize)
                    {
                        throw new ProposalConflictException(string.Join(" ", readiness.BlockingReasons));
                    }

                    copy.Finalize(issuedAt, issuedBy);
                    copy.LastModified = issuedAt;
                    copy.LastModifiedBy = issuedBy;
                    proposal.SnapshotRevision(copy);
                    dbContext.ProposalActivities.AddRange(proposal.Activities);
                    dbContext.ProposalProductLines.AddRange(proposal.ProductLines);
                    dbContext.Set<ProposalManualItem>().AddRange(proposal.ManualItems);
                }

                if (request.Fields is null && proposal.RevisionNumber == 1 && request.ReviewVersion is not null &&
                    !string.Equals(request.ReviewVersion, InitialReviewVersion(proposal), StringComparison.Ordinal)
                    && request.ReviewVersion != (await BuildIssueReviewAsync(proposal, cancellationToken)).Version)
                {
                    throw new ProposalConflictException("The saved Proposal changed. Review it again before issuing.");
                }
                if (!await RecipientHasAccessAsync(proposal, cancellationToken))
                {
                    throw new ProposalConflictException("The Proposal recipient no longer has access to this Site.");
                }
                proposal.EnsureCanIssue();
                if (proposal.RevisionNumber == 1 && proposal.ProductLines.Any(line =>
                    !line.SourceOfferActivitySectionId.HasValue
                    || (line.SelectedPriceAmount.HasValue && line.SelectedProductUrl is null)))
                {
                    var references = await LoadHistoricalBreakdownReferencesAsync(proposal, cancellationToken);
                    proposal.CompleteProductBreakdown(references);
                }

                byte[] pdf;
                try
                {
                    var breakdown = ProposalBreakdownDto.FromSnapshot(proposal);
                    var issuerDisplayName = await GetIssuerDisplayNameAsync(issuedBy);
                    pdf = pdfRenderer.Render(proposal, breakdown, issuedAt, issuerDisplayName);
                }
                catch (Exception exception) when (exception is not OperationCanceledException)
                {
                    throw new ProposalConflictException("The Proposal PDF could not be generated from its snapshot.", exception);
                }

                var uploaded = await documentStorage.UploadAsync(
                    proposal.Id, proposal.NumberId, proposal.RevisionNumber, pdf, issuedAt, cancellationToken);
                stored = uploaded;
                var document = ProposalDocument.Create(
                    proposal, uploaded.BlobName, uploaded.FileName, uploaded.ContentType,
                    uploaded.ContentLength, uploaded.Sha256, uploaded.StoredAt);
                dbContext.ProposalDocuments.Add(document);
                proposal.Issue(issuedAt, issuedBy, document);
                proposal.LastModified = issuedAt;
                proposal.LastModifiedBy = issuedBy;
                openRequest?.ResolveWithRevision(issuedBy, issuedAt, proposal.Id);
                await dbContext.SaveChangesAsync(cancellationToken);
                return true;
            }, cancellationToken);
        }
        catch
        {
            if (stored is not null)
            {
                try
                {
                    // The commit outcome may be ambiguous when the connection drops.
                    if (!await dbContext.ProposalDocuments.AsNoTracking().AnyAsync(
                            document => document.BlobName == stored.BlobName, CancellationToken.None))
                    {
                        await documentStorage.DeleteIfExistsAsync(stored.BlobName, CancellationToken.None);
                    }
                }
                catch (Exception cleanupException)
                {
                    logger.LogWarning(cleanupException, "Unable to clean up Proposal PDF blob {BlobName}.", stored.BlobName);
                }
            }

            throw;
        }
    }

    private async Task<string?> GetIssuerDisplayNameAsync(string issuedBy)
    {
        var displayName = (await identityService.GetUserNameAsync(issuedBy))?.Trim();
        if (string.IsNullOrEmpty(displayName)
            || string.Equals(displayName, issuedBy, StringComparison.OrdinalIgnoreCase)
            || Guid.TryParse(displayName, out _)
            || displayName.All(char.IsAsciiDigit)
            || MailAddress.TryCreate(displayName, out _)
            || (user.Email is { Length: > 0 } email
                && displayName.Contains(email, StringComparison.OrdinalIgnoreCase)))
        {
            return null;
        }

        return displayName;
    }

    public async Task<ProposalDetailsDto> GetByIdAsync(
        Guid siteId,
        Guid proposalId,
        CancellationToken cancellationToken)
    {
        var proposal = await LoadProposalAsync(
            siteId,
            proposalId,
            tracked: false,
            cancellationToken);
        var supersededBy = await GetSupersedingRevisionAsync(
            proposal,
            cancellationToken);
        var previous = proposal.PreviousProposalId is { } baseId
            ? await dbContext.Proposals.AsNoTracking().SingleAsync(item => item.Id == baseId, cancellationToken)
            : proposal.RevisionNumber > 1 && proposal.Status == ProposalStatus.Draft
                ? await FindLatestIssuedAsync(proposal, cancellationToken)
                : null;
        var activeDraft = proposal.IsClientVisible() && !supersededBy.HasValue
            ? await FindDraftAsync(proposal, cancellationToken)
            : null;
        var requests = await LoadRequestsAsync(proposal.Id, cancellationToken);
        var baseRequests = previous is null ? requests : await LoadRequestsAsync(previous.Id, cancellationToken);
        var openRequest = (proposal.Status == ProposalStatus.Draft ? baseRequests : requests)
            .SingleOrDefault(item => item.Status == ProposalChangeRequestStatus.Open);
        var linkedRequest = baseRequests.SingleOrDefault(item => item.Id == proposal.ChangeRequestId);
        var openRequestRevision = proposal.Status == ProposalStatus.Draft
            ? previous?.RevisionNumber ?? proposal.RevisionNumber : proposal.RevisionNumber;
        var difference = previous is not null && proposal.Status != ProposalStatus.Discarded
            && (proposal.IssuedAt.HasValue || proposal.PreviousProposalId.HasValue)
            ? await LoadDifferenceAsync(proposal, previous, cancellationToken)
            : null;
        return ProposalDetailsDto.From(proposal, supersededBy) with
        {
            Breakdown = await LoadBreakdownAsync(proposal, cancellationToken),
            Difference = difference,
            BaseProposalId = previous?.Id,
            BaseRevisionNumber = previous?.RevisionNumber,
            WorkingOfferId = proposal.PreviousProposalId.HasValue ? proposal.SourceOfferId : null,
            HistoryOfferId = proposal.RevisionNumber == 1 ? proposal.SourceOfferId
                : await Family(proposal).AsNoTracking().Where(item => item.RevisionNumber == 1)
                    .Select(item => (Guid?)item.SourceOfferId).SingleAsync(cancellationToken),
            ActiveRevisionDraftId = activeDraft?.Id,
            CanStartRevision = !supersededBy.HasValue && (proposal.Status is ProposalStatus.Issued or ProposalStatus.Rejected),
            CanRespond = ProposalActions.CanAccept(proposal, supersededBy,
                requests.Any(item => item.Status == ProposalChangeRequestStatus.Open), ProposalActions.Today(clock.GetUtcNow())),
            ChangeSummary = proposal.ChangeSummary,
            InitialReviewVersion = proposal.RevisionNumber == 1 && proposal.Status == ProposalStatus.Draft
                ? InitialReviewVersion(proposal) : null,
            DiscardReason = proposal.DiscardReason,
            OpenChangeRequest = openRequest is null ? null : ProposalChangeRequestDto.From(openRequest, openRequestRevision),
            LinkedChangeRequest = linkedRequest is null ? null : ProposalChangeRequestDto.From(linkedRequest, previous?.RevisionNumber ?? proposal.RevisionNumber),
            ChangeRequests = requests.Select(item => ProposalChangeRequestDto.From(item, proposal.RevisionNumber)).ToList()
        };
    }

    private static string InitialReviewVersion(Proposal proposal) =>
        Application.WorkPlans.PurchaseComparison.Fingerprint(new { proposal.Id, proposal.RowVersion });

    public async Task<IReadOnlyList<ProposalSummaryDto>> GetHistoryAsync(
        Guid siteId, Guid offerId, CancellationToken cancellationToken)
    {
        if (!await dbContext.Offers.AsNoTracking().AnyAsync(
                offer => offer.Id == offerId && offer.SiteId == siteId, cancellationToken))
        {
            throw new NotFoundException(nameof(Offer), offerId.ToString());
        }

        var number = await dbContext.Proposals.AsNoTracking()
            .Where(item => item.SiteId == siteId && item.SourceOfferId == offerId)
            .Select(item => (int?)item.NumberId).FirstOrDefaultAsync(cancellationToken);
        if (!number.HasValue)
        {
            return [];
        }

        var proposals = await dbContext.Proposals.AsNoTracking()
            .Where(item => item.SiteId == siteId && item.NumberId == number)
            .OrderByDescending(item => item.RevisionNumber)
            .ThenBy(item => item.Status == ProposalStatus.Discarded)
            .ThenByDescending(item => item.Created)
            .Select(item => new
            {
                Proposal = item,
                HasPdf = item.Document != null,
                HasOpenRequest = dbContext.ProposalChangeRequests.Any(request =>
                    request.ProposalId == item.Id && request.Status == ProposalChangeRequestStatus.Open)
            }).ToListAsync(cancellationToken);
        var latestIssued = proposals.Where(item => item.Proposal.IsClientVisible())
            .Select(item => (int?)item.Proposal.RevisionNumber).Max();
        var today = ProposalActions.Today(clock.GetUtcNow());
        return proposals.Select(item =>
        {
            int? supersededBy = latestIssued > item.Proposal.RevisionNumber ? latestIssued : null;
            return ProposalSummaryDto.From(item.Proposal, supersededBy) with
            {
                HasOpenChangeRequest = item.HasOpenRequest,
                HasPdf = item.HasPdf,
                CanRespond = ProposalActions.CanAccept(item.Proposal, supersededBy, item.HasOpenRequest, today)
            };
        }).ToList();
    }

    public async Task<ProposalPdfInfoDto> GetPdfInfoAsync(
        Guid siteId,
        Guid proposalId,
        CancellationToken cancellationToken)
    {
        var proposal = await dbContext.Proposals
            .AsNoTracking()
            .Include(item => item.Document)
            .SingleOrDefaultAsync(
                item => item.Id == proposalId && item.SiteId == siteId,
                cancellationToken)
            ?? throw new NotFoundException(nameof(Proposal), proposalId.ToString());
        if (!proposal.IsClientVisible() || proposal.Document is null)
        {
            throw new ProposalConflictException(
                "A PDF is available only for an issued Proposal.");
        }

        return new ProposalPdfInfoDto(
            proposal.Document.FileName,
            proposal.Document.ContentType);
    }

    public async Task<ProposalFileResponse> DownloadPdfAsync(
        Guid siteId,
        Guid proposalId,
        string userId,
        CancellationToken cancellationToken)
    {
        if (!await identityService.IsInRoleAsync(userId, UserRoles.Administrator))
        {
            throw new ForbiddenAccessException();
        }

        var proposal = await dbContext.Proposals
            .AsNoTracking()
            .Include(item => item.Document)
            .SingleOrDefaultAsync(
                item => item.Id == proposalId && item.SiteId == siteId,
                cancellationToken)
            ?? throw new NotFoundException(nameof(Proposal), proposalId.ToString());
        if (!proposal.IsClientVisible() || proposal.Document is null)
        {
            throw new NotFoundException("Proposal PDF", proposalId.ToString());
        }

        return await documentStorage.DownloadAsync(
            proposal.Document.BlobName,
            proposal.Document.FileName,
            cancellationToken);
    }

    public async Task<IReadOnlyList<ClientProposalSummaryDto>> GetClientListAsync(
        Guid siteId,
        CancellationToken cancellationToken)
    {
        var userId = GetCurrentUserId();
        var hasSiteAccess = await dbContext.Sites
            .AsNoTracking()
            .AnyAsync(site => site.Id == siteId
                && site.Users.Any(siteUser => siteUser.Id == userId),
                cancellationToken);
        if (!hasSiteAccess)
        {
            throw new NotFoundException(nameof(Site), siteId.ToString());
        }

        var proposals = await dbContext.Proposals
            .AsNoTracking()
            .Where(proposal => proposal.SiteId == siteId
                && proposal.RecipientUserId == userId
                && proposal.Site.Users.Any(siteUser => siteUser.Id == userId)
                && (proposal.Status == ProposalStatus.Issued
                    || proposal.Status == ProposalStatus.Accepted
                    || proposal.Status == ProposalStatus.Rejected))
            .OrderByDescending(proposal => proposal.IssuedAt)
            .ThenByDescending(proposal => proposal.RevisionNumber)
            .Select(proposal => new
            {
                Proposal = proposal,
                HasManualItems = proposal.ManualItems.Any(),
                HasOpenRequest = dbContext.ProposalChangeRequests.Any(request =>
                    request.ProposalId == proposal.Id && request.Status == ProposalChangeRequestStatus.Open),
                HasPendingSupplement = proposal.Status == ProposalStatus.Accepted
                    && dbContext.Set<ProposalSupplement>().Any(item => item.ProposalId == proposal.Id
                        && item.Status == SupplementStatus.Pending),
                ApprovedPriceDelta = proposal.Status == ProposalStatus.Accepted
                    ? dbContext.Set<ProposalSupplement>().Where(item => item.ProposalId == proposal.Id
                        && item.Status == SupplementStatus.Approved).Sum(item => item.PriceDelta)
                    : 0m,
                SupersededBy = dbContext.Proposals
                    .Where(candidate => candidate.SiteId == proposal.SiteId && candidate.NumberId == proposal.NumberId
                        && candidate.RevisionNumber > proposal.RevisionNumber && candidate.IssuedAt != null)
                    .Max(candidate => (int?)candidate.RevisionNumber)
            })
            .ToListAsync(cancellationToken);
        var today = ProposalActions.Today(clock.GetUtcNow());
        return proposals.Select(item => ClientProposalSummaryDto.From(
            item.Proposal, item.SupersededBy, item.HasManualItems, item.HasOpenRequest, today) with
        {
            HasPendingSupplement = item.HasPendingSupplement,
            CurrentAgreedTotal = item.Proposal.Status == ProposalStatus.Accepted
                ? ExactCommercialTotalsDto.FormatAmount(item.Proposal.Total + item.ApprovedPriceDelta)
                : null
        }).ToList();
    }

    public Task<ClientProposalDetailsDto> GetClientByIdAsync(
        Guid siteId,
        Guid proposalId,
        CancellationToken cancellationToken) =>
        InFamilyAsync(siteId, proposalId, async () =>
        {
            var userId = GetCurrentUserId();
            var viewedAt = clock.GetUtcNow();
            await dbContext.Proposals
                .Where(proposal => proposal.Id == proposalId
                    && proposal.SiteId == siteId
                    && proposal.RecipientUserId == userId
                    && proposal.Site.Users.Any(siteUser => siteUser.Id == userId)
                    && (proposal.Status == ProposalStatus.Issued
                        || proposal.Status == ProposalStatus.Accepted
                        || proposal.Status == ProposalStatus.Rejected)
                    && proposal.FirstViewedAt == null)
                .ExecuteUpdateAsync(
                    updates => updates.SetProperty(
                        proposal => proposal.FirstViewedAt,
                        viewedAt),
                    cancellationToken);

            var proposal = await LoadAuthorizedClientProposalAsync(
                siteId,
                proposalId,
                userId,
                tracked: false,
                cancellationToken);
            var supersededBy = await GetSupersedingRevisionAsync(
                proposal,
                cancellationToken);
            return await MapClientDetailsAsync(proposal, supersededBy, cancellationToken);
        }, cancellationToken);

    public Task<ClientProposalDetailsDto> RespondAsync(RespondToProposalCommand request, CancellationToken cancellationToken) =>
        InFamilyAsync(request.SiteId, request.ProposalId, async () =>
        {
            var userId = GetCurrentUserId();
            var proposal = await LoadAuthorizedClientProposalAsync(
                request.SiteId, request.ProposalId, userId, tracked: true, cancellationToken);
            await RequireCurrentIssuedAsync(proposal, cancellationToken);
            var openRequest = await FindOpenRequestAsync(proposal.Id, cancellationToken);
            var now = clock.GetUtcNow();
            var decision = request.Decision == nameof(ProposalStatus.Accepted)
                ? ProposalStatus.Accepted
                : ProposalStatus.Rejected;

            if (decision == ProposalStatus.Accepted)
            {
                if (!ProposalActions.CanAccept(proposal, supersededBy: null, openRequest is not null, ProposalActions.Today(now)))
                {
                    throw new ProposalConflictException(openRequest is not null
                        ? "Withdraw the open change request before accepting this revision."
                        : "The validity date of this revision has passed.");
                }

                var draft = await FindDraftAsync(proposal, cancellationToken);
                if (draft is not null)
                {
                    await DiscardDraftAsync(draft, "Base Accepted", cancellationToken);
                }
            }
            else
            {
                openRequest?.CloseByRejection(userId, now);
            }

            proposal.Respond(decision, now, userId, request.Comment);
            if (decision == ProposalStatus.Accepted)
            {
                dbContext.Set<WorkPlan>().Add(WorkPlan.Create(proposal));
            }

            SetAuditValues(proposal, isNew: false);
            await dbContext.SaveChangesAsync(cancellationToken);
            return await MapClientDetailsAsync(proposal, supersededBy: null, cancellationToken);
        }, cancellationToken);

    public async Task<ProposalPdfInfoDto> GetClientPdfInfoAsync(
        Guid siteId,
        Guid proposalId,
        CancellationToken cancellationToken)
    {
        var proposal = await LoadAuthorizedClientProposalAsync(
            siteId,
            proposalId,
            GetCurrentUserId(),
            tracked: false,
            cancellationToken);
        if (proposal.Document is null)
        {
            throw new NotFoundException("Proposal PDF", proposalId.ToString());
        }

        return new ProposalPdfInfoDto(
            proposal.Document.FileName,
            proposal.Document.ContentType);
    }

    public async Task<ProposalFileResponse> DownloadClientPdfAsync(
        Guid siteId,
        Guid proposalId,
        string ticketUserId,
        CancellationToken cancellationToken)
    {
        var userId = GetCurrentUserId();
        if (!string.Equals(userId, ticketUserId, StringComparison.Ordinal))
        {
            throw new NotFoundException("Proposal PDF", proposalId.ToString());
        }

        var proposal = await LoadAuthorizedClientProposalAsync(
            siteId,
            proposalId,
            userId,
            tracked: false,
            cancellationToken);
        if (proposal.Document is null)
        {
            throw new NotFoundException("Proposal PDF", proposalId.ToString());
        }

        return await documentStorage.DownloadAsync(
            proposal.Document.BlobName,
            proposal.Document.FileName,
            cancellationToken);
    }

    private async Task<Proposal> LoadProposalAsync(
        Guid siteId,
        Guid proposalId,
        bool tracked,
        CancellationToken cancellationToken)
    {
        var query = dbContext.Proposals
            .Include(item => item.Document)
            .Include(item => item.ManualItems)
            .Include(item => item.Activities)
            .ThenInclude(activity => activity.Sections)
            .Include(item => item.ProductLines)
            .AsSplitQuery();
        var proposal = await (tracked ? query : query.AsNoTrackingWithIdentityResolution())
            .SingleOrDefaultAsync(
                item => item.Id == proposalId && item.SiteId == siteId,
                cancellationToken);
        return proposal
            ?? throw new NotFoundException(nameof(Proposal), proposalId.ToString());
    }

    private async Task<Proposal> LoadAuthorizedClientProposalAsync(
        Guid siteId,
        Guid proposalId,
        string userId,
        bool tracked,
        CancellationToken cancellationToken)
    {
        var query = dbContext.Proposals
            .Include(proposal => proposal.Document)
            .Include(proposal => proposal.ManualItems)
            .Include(proposal => proposal.Activities)
            .ThenInclude(activity => activity.Sections)
            .Include(proposal => proposal.ProductLines)
            .Where(proposal => proposal.Id == proposalId
                && proposal.SiteId == siteId
                && proposal.RecipientUserId == userId
                && proposal.Site.Users.Any(siteUser => siteUser.Id == userId)
                && (proposal.Status == ProposalStatus.Issued
                    || proposal.Status == ProposalStatus.Accepted
                    || proposal.Status == ProposalStatus.Rejected))
            .AsSplitQuery();
        var proposal = await (tracked
                ? query
                : query.AsNoTrackingWithIdentityResolution())
            .SingleOrDefaultAsync(cancellationToken);
        return proposal
            ?? throw new NotFoundException(nameof(Proposal), proposalId.ToString());
    }

    private async Task<int?> GetSupersedingRevisionAsync(
        Proposal proposal,
        CancellationToken cancellationToken) =>
        await dbContext.Proposals
            .AsNoTracking()
            .Where(candidate => candidate.SiteId == proposal.SiteId && candidate.NumberId == proposal.NumberId
                && candidate.RevisionNumber > proposal.RevisionNumber && candidate.IssuedAt != null)
            .Select(candidate => (int?)candidate.RevisionNumber)
            .MaxAsync(cancellationToken);

    private string GetCurrentUserId() =>
        user.Id ?? throw new UnauthorizedAccessException();

    private void SetAuditValues(Proposal proposal, bool isNew)
    {
        var now = clock.GetUtcNow();
        var userId = user.Id ?? throw new UnauthorizedAccessException();
        if (isNew)
        {
            proposal.Created = now;
            proposal.CreatedBy = userId;
        }

        proposal.LastModified = now;
        proposal.LastModifiedBy = userId;
    }
}
