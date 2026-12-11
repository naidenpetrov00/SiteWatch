using System.Data;
using Application.Offers;
using Application.Offers.Commands;
using Application.Offers.Finalization;
using Application.Offers.Queries;
using Application.Offers.Pricing;
using Application.Proposals;
using Application.WorkPlans;
using Application.Products.Queries;
using Application.SeedWork.Interfaces;
using Application.SeedWork.Models;
using Application.SeedWork.Queries;
using Ardalis.GuardClauses;
using Domain.Entities;
using Domain.SeedWork.Enums;
using FluentValidation;
using FluentValidation.Results;
using Infrastructure.Data;
using Microsoft.EntityFrameworkCore;
using Microsoft.Data.SqlClient;

namespace Infrastructure.Offers.Services;

public sealed class OfferService(ApplicationDbContext dbContext, IUser user) : IOfferService
{
    public async Task<Guid> CreateAsync(
        Guid siteId,
        CancellationToken cancellationToken)
    {
        var site = await dbContext.Sites
            .SingleOrDefaultAsync(item => item.Id == siteId, cancellationToken);
        if (site is null)
        {
            throw new NotFoundException(nameof(Site), siteId.ToString());
        }

        var offer = Offer.Create(site);
        var defaultRetailers = await dbContext.Retailers
            .Where(retailer => retailer.IsActive && retailer.IsDefaultForOffers)
            .OrderBy(retailer => retailer.DisplayName)
            .ThenBy(retailer => retailer.Id)
            .ToListAsync(cancellationToken);
        foreach (var retailer in defaultRetailers)
        {
            dbContext.OfferRetailerComparisons.Add(offer.AddRetailer(retailer));
        }

        SetAuditValues(offer, isNew: true);
        dbContext.Offers.Add(offer);
        await dbContext.SaveChangesAsync(cancellationToken);

        return offer.Id;
    }

    public Task UpdateMetadataAsync(
        UpdateOfferMetadataCommand request,
        CancellationToken cancellationToken) =>
        ExecuteMutationAsync(
            async () =>
            {
                var offer = await GetTrackedOfferAsync(
                    request.SiteId,
                    request.OfferId,
                    cancellationToken);
                EnsureDraft(offer);
                offer.UpdateMetadata(request.Title, request.Notes);
                SetAuditValues(offer, isNew: false);
            },
            "The metadata could not be updated because the Offer changed.",
            cancellationToken);

    public Task<Guid> AddActivityAsync(
        AddOfferActivityCommand request,
        CancellationToken cancellationToken) =>
        ExecuteMutationAsync(
            async () =>
            {
                var offer = await GetTrackedOfferGraphAsync(
                    request.SiteId,
                    request.OfferId,
                    cancellationToken);
                EnsureDraft(offer);
                if (offer.Activities.Any(
                        selected => selected.SourceActivityId == request.ActivityId))
                {
                    throw new OfferConflictException(
                        "The activity is already included in this offer.");
                }

                var activity = await dbContext.ActivityCatalogNodes
                    .OfType<Activity>()
                    .Include(current => current.RequirementSections)
                    .ThenInclude(section => section.ProductRequirements)
                    .ThenInclude(requirement => requirement.ProductType)
                    .ThenInclude(productType => productType.Category)
                    .SingleOrDefaultAsync(
                        current => current.Id == request.ActivityId,
                        cancellationToken);
                if (activity is null)
                {
                    throw new NotFoundException(nameof(Activity), request.ActivityId.ToString());
                }

                if (activity.Status != ActivityStatus.Active)
                {
                    throw new OfferConflictException(
                        "Only active activities can be added to an offer.");
                }

                var measurements = ValidateSourceMeasurements(
                    activity.RequirementSections,
                    request.SectionMeasurements);
                var sortOrder = offer.Activities.Count == 0
                    ? 0
                    : offer.Activities.Max(selected => selected.SortOrder) + 1;
                var offerActivity = OfferActivity.Create(offer, activity, sortOrder);
                offer.AddActivity(offerActivity);
                dbContext.OfferActivities.Add(offerActivity);

                foreach (var sourceSection in activity.RequirementSections
                             .OrderBy(section => section.SortOrder)
                             .ThenBy(section => section.Id))
                {
                    var offerSection = offerActivity.AddSection(
                        sourceSection,
                        measurements[sourceSection.Id]);
                    foreach (var sourceRequirement in sourceSection.ProductRequirements
                                 .OrderBy(requirement => requirement.SortOrder)
                                 .ThenBy(requirement => requirement.Id))
                    {
                        var offerRequirement = offerSection.AddRequirement(sourceRequirement);
                        dbContext.OfferProductRequirements.Add(offerRequirement);
                    }
                }

                SetAuditValues(offer, isNew: false);
                return offerActivity.Id;
            },
            "The activity could not be added because the Offer or catalog changed.",
            cancellationToken);

    public Task<OfferManualItemDto> AddManualItemAsync(
        AddOfferManualItemCommand request, CancellationToken cancellationToken) =>
        ExecuteMutationAsync(
            async () =>
            {
                var offer = await LoadManualItemsForMutationAsync(request.SiteId, request.OfferId, cancellationToken);
                var input = request.Item;
                var item = offer.AddManualItem(
                    input.GetKind(), input.Name!, input.Quantity, input.Unit!, input.UnitPrice!.Value);
                dbContext.OfferManualItems.Add(item);
                SetAuditValues(offer, isNew: false);
                return OfferManualItemDto.From(item);
            },
            "The manual item could not be added because the Offer changed.",
            cancellationToken);

    public Task UpdateManualItemAsync(
        UpdateOfferManualItemCommand request, CancellationToken cancellationToken) =>
        ExecuteMutationAsync(
            async () =>
            {
                var offer = await LoadManualItemsForMutationAsync(request.SiteId, request.OfferId, cancellationToken);
                var item = FindManualItem(offer, request.ItemId);
                var input = request.Item;
                offer.UpdateManualItem(
                    item, input.GetKind(), input.Name!, input.Quantity, input.Unit!, input.UnitPrice!.Value);
                SetAuditValues(offer, isNew: false);
            },
            "The manual item could not be updated because the Offer changed.",
            cancellationToken);

    public Task RemoveManualItemAsync(
        RemoveOfferManualItemCommand request, CancellationToken cancellationToken) =>
        ExecuteMutationAsync(
            async () =>
            {
                var offer = await LoadManualItemsForMutationAsync(request.SiteId, request.OfferId, cancellationToken);
                var item = FindManualItem(offer, request.ItemId);
                offer.RemoveManualItem(item);
                dbContext.OfferManualItems.Remove(item);
                SetAuditValues(offer, isNew: false);
            },
            "The manual item could not be removed because the Offer changed.",
            cancellationToken);

    public Task RemoveActivityAsync(
        Guid siteId,
        Guid offerId,
        Guid offerActivityId,
        CancellationToken cancellationToken) =>
        ExecuteMutationAsync(
            async () =>
            {
                var offer = await GetTrackedOfferGraphAsync(
                    siteId,
                    offerId,
                    cancellationToken);
                EnsureDraft(offer);
                var activity = offer.Activities.SingleOrDefault(
                    current => current.Id == offerActivityId);
                if (activity is null)
                {
                    throw new NotFoundException(
                        nameof(OfferActivity),
                        offerActivityId.ToString());
                }

                var affectedLines = activity.Sections
                    .SelectMany(section => section.ProductRequirements)
                    .Select(requirement => requirement.ProductLine)
                    .Where(line => line is not null)
                    .Cast<OfferProductLine>()
                    .ToList();
                foreach (var line in affectedLines)
                {
                    if (line.PriceSelection is not null)
                    {
                        dbContext.OfferProductPriceSelections.Remove(line.PriceSelection);
                    }
                    offer.RemoveProductLine(line);
                    dbContext.OfferProductLines.Remove(line);
                }

                offer.RemoveActivity(activity);
                dbContext.OfferActivities.Remove(activity);
                SetAuditValues(offer, isNew: false);
            },
            "The activity could not be removed because the Offer changed.",
            cancellationToken);

    public Task UpdateActivityMeasurementsAsync(
        UpdateOfferActivityMeasurementsCommand request,
        CancellationToken cancellationToken) =>
        ExecuteMutationAsync(
            async () =>
            {
                var offer = await GetTrackedOfferGraphAsync(
                    request.SiteId,
                    request.OfferId,
                    cancellationToken);
                EnsureDraft(offer);
                var activity = offer.Activities.SingleOrDefault(
                    current => current.Id == request.OfferActivityId);
                if (activity is null)
                {
                    throw new NotFoundException(
                        nameof(OfferActivity),
                        request.OfferActivityId.ToString());
                }

                var measurements = ValidateOfferMeasurements(
                    activity.Sections,
                    request.SectionMeasurements);
                offer.UpdateActivityMeasurements(activity, measurements);

                SetAuditValues(offer, isNew: false);
            },
            "The measurements could not be updated because the Offer changed.",
            cancellationToken);

    public Task UpdateActivitySectionPricingAsync(
        UpdateOfferActivitySectionPricingCommand request,
        CancellationToken cancellationToken) =>
        ExecuteMutationAsync(
            async () =>
            {
                var offer = await GetTrackedOfferGraphAsync(
                    request.SiteId,
                    request.OfferId,
                    cancellationToken);
                EnsureDraft(offer);
                var activity = offer.Activities.SingleOrDefault(
                    current => current.Id == request.OfferActivityId);
                if (activity is null)
                {
                    throw new NotFoundException(
                        nameof(OfferActivity),
                        request.OfferActivityId.ToString());
                }

                var pricing = ValidateOfferSectionPricing(
                    activity.Sections,
                    request.SectionPricing);
                offer.UpdateActivitySectionPricing(activity, pricing);
                SetAuditValues(offer, isNew: false);
            },
            "The activity pricing could not be updated because the Offer changed.",
            cancellationToken);

    public async Task<OfferProductLineDto> SelectRequirementProductAsync(
        SelectOfferRequirementProductCommand request,
        CancellationToken cancellationToken)
    {
        OfferProductLine? selectedLine = null;
        await ExecuteMutationAsync(
            async () =>
            {
                var offer = await GetTrackedOfferGraphAsync(
                    request.SiteId,
                    request.OfferId,
                    cancellationToken);
                EnsureDraft(offer);
                var requirement = offer.Activities
                    .SelectMany(activity => activity.Sections)
                    .SelectMany(section => section.ProductRequirements)
                    .SingleOrDefault(current => current.Id == request.OfferRequirementId);
                if (requirement is null)
                {
                    throw new NotFoundException(
                        nameof(OfferProductRequirement),
                        request.OfferRequirementId.ToString());
                }

                var product = await dbContext.Products
                    .Include(current => current.ProductType)
                    .ThenInclude(productType => productType.Category)
                    .SingleOrDefaultAsync(
                        current => current.Id == request.ProductId,
                        cancellationToken);
                if (product is null)
                {
                    throw new NotFoundException(nameof(Product), request.ProductId.ToString());
                }

                var previousSelection = requirement.ProductLine?.PriceSelection;
                var isNew = requirement.ProductLine is null;
                try
                {
                    selectedLine = requirement.SelectProduct(offer, product);
                    if (isNew)
                    {
                        offer.AddProductLine(selectedLine);
                        dbContext.OfferProductLines.Add(selectedLine);
                    }
                    else if (previousSelection is not null
                             && selectedLine.PriceSelection is null)
                    {
                        dbContext.OfferProductPriceSelections.Remove(previousSelection);
                    }
                }
                catch (InvalidOperationException exception)
                {
                    throw new OfferConflictException(exception.Message, exception);
                }

                SetAuditValues(offer, isNew: false);
            },
            "The Product could not be selected because the Offer or catalog changed.",
            cancellationToken);

        return OfferDetailsDto.ToProductLineDto(selectedLine!);
    }

    public Task ClearRequirementProductAsync(
        Guid siteId,
        Guid offerId,
        Guid offerRequirementId,
        CancellationToken cancellationToken) =>
        ExecuteMutationAsync(
            async () =>
            {
                var offer = await GetTrackedOfferGraphAsync(siteId, offerId, cancellationToken);
                EnsureDraft(offer);
                var requirement = offer.Activities
                    .SelectMany(activity => activity.Sections)
                    .SelectMany(section => section.ProductRequirements)
                    .SingleOrDefault(current => current.Id == offerRequirementId);
                if (requirement is null)
                {
                    throw new NotFoundException(
                        nameof(OfferProductRequirement),
                        offerRequirementId.ToString());
                }

                var line = requirement.ClearProduct();
                if (line is null)
                {
                    return;
                }
                if (line.PriceSelection is not null)
                {
                    dbContext.OfferProductPriceSelections.Remove(line.PriceSelection);
                }
                offer.RemoveProductLine(line);
                dbContext.OfferProductLines.Remove(line);
                SetAuditValues(offer, isNew: false);
            },
            "The Product selection could not be cleared because the Offer changed.",
            cancellationToken);

    public async Task<IReadOnlyList<ProductLookupDto>> GetRequirementProductCandidatesAsync(
        OfferRequirementProductCandidatesQuery request,
        CancellationToken cancellationToken)
    {
        var offer = await GetTrackedOfferGraphAsync(
            request.SiteId,
            request.OfferId,
            cancellationToken);
        EnsureDraft(offer);
        var requirement = offer.Activities
            .SelectMany(activity => activity.Sections)
            .SelectMany(section => section.ProductRequirements)
            .SingleOrDefault(current => current.Id == request.OfferRequirementId);
        if (requirement is null)
        {
            throw new NotFoundException(
                nameof(OfferProductRequirement),
                request.OfferRequirementId.ToString());
        }

        var normalized = NormalizeSearch(request.SearchTerm);
        var hasNumberId = int.TryParse(request.SearchTerm?.Trim(), out var numberId);
        var products = await dbContext.Products
            .AsNoTracking()
            .Include(product => product.ProductType)
            .ThenInclude(productType => productType.Category)
            .Where(product => product.ProductTypeId == requirement.ProductTypeId
                && product.Status == ProductStatus.Active
                && (normalized.Length == 0
                    || product.SearchIdentity.Contains(normalized)
                    || hasNumberId && product.NumberId == numberId))
            .OrderBy(product => product.Title)
            .ThenBy(product => product.Id)
            .Take(20)
            .ToListAsync(cancellationToken);
        return products.Select(ProductLookupDto.From).ToList();
    }

    public Task ArchiveAsync(
        Guid siteId,
        Guid offerId,
        CancellationToken cancellationToken) =>
        ExecuteMutationAsync(
            async () =>
            {
                var offer = await GetTrackedOfferAsync(siteId, offerId, cancellationToken);
                EnsureOrdinaryOffer(offer);
                if (offer.Archive())
                {
                    SetAuditValues(offer, isNew: false);
                }
            },
            "The Offer could not be archived because it changed.",
            cancellationToken);

    public async Task<OfferFinalizationReadinessDto> GetReadinessAsync(
        Guid siteId,
        Guid offerId,
        CancellationToken cancellationToken)
    {
        var offer = await LoadFinalizationOfferAsync(
            siteId,
            offerId,
            tracked: false,
            cancellationToken: cancellationToken);
        var readiness = await EvaluateReadinessAsync(offer, cancellationToken);
        return readiness with { ReviewVersion = ReadinessVersion(offer, readiness) };
    }

    public async Task<InitialProposalReviewDto> ReviewInitialProposalAsync(
        InitialProposalReviewQuery request, CancellationToken token)
    {
        await using var transaction = await dbContext.Database.BeginTransactionAsync(IsolationLevel.Serializable, token);
        var offer = await LoadFinalizationOfferAsync(request.SiteId, request.OfferId, tracked: false, token);
        EnsureOrdinaryOffer(offer);
        var readiness = await EvaluateReadinessAsync(offer, token);
        var review = await BuildInitialReviewAsync(offer, readiness, request.Fields, token);
        await transaction.CommitAsync(token);
        return review;
    }

    public Task FinalizeAsync(Guid siteId, Guid offerId, CancellationToken cancellationToken) =>
        FinalizeAsync(new FinalizeOfferCommand(siteId, offerId), cancellationToken);

    public Task FinalizeAsync(FinalizeOfferCommand request, CancellationToken cancellationToken) =>
        ExecuteMutationAsync(
            async () =>
            {
                var offer = await LoadFinalizationOfferAsync(request.SiteId, request.OfferId, true, cancellationToken);
                EnsureOrdinaryOffer(offer);
                var readiness = await EvaluateReadinessAsync(offer, cancellationToken);
                if (request.ProposalFields is { } fields)
                {
                    var review = await BuildInitialReviewAsync(offer, readiness, fields, cancellationToken);
                    if (review.BlockingReasons.Count > 0)
                    {
                        throw new OfferConflictException(string.Join(" ", review.BlockingReasons));
                    }
                    if (request.ReviewVersion != review.Version)
                    {
                        throw new OfferConflictException("The offer, recipient or review fields changed. Review them again before finalizing.");
                    }
                }
                else if (request.ReviewVersion is not null && request.ReviewVersion != ReadinessVersion(offer, readiness))
                {
                    throw new OfferConflictException("The offer changed. Review it again before finalizing.");
                }

                if (!readiness.CanFinalize)
                {
                    throw new OfferConflictException(
                        string.Join(" ", readiness.BlockingReasons));
                }

                var now = DateTimeOffset.UtcNow;
                var userId = user.Id ?? throw new UnauthorizedAccessException();
                offer.Finalize(now, userId);
                offer.LastModified = now;
                offer.LastModifiedBy = userId;
            },
            "The Offer could not be finalized because it changed.",
            cancellationToken);

    private async Task<InitialProposalReviewDto> BuildInitialReviewAsync(
        Offer offer, OfferFinalizationReadinessDto readiness, InitialProposalFields fields, CancellationToken token)
    {
        var recipient = ProposalRecipientReview.From(offer.Site.PrimaryClientUser);
        if (recipient is not null && !await dbContext.Sites.AnyAsync(
                site => site.Id == offer.SiteId && site.Users.Any(person => person.Id == recipient.UserId), token))
        {
            recipient = null;
        }
        var blockers = offer.Status == OfferStatus.Finalized ? new List<string>() : readiness.BlockingReasons.ToList();
        if (offer.Status == OfferStatus.Archived) blockers.Add("This offer is archived.");
        if (recipient is null) blockers.Add("Set a valid primary client recipient in Site settings.");
        blockers.AddRange(fields.GetBlockingReasons());

        var version = PurchaseComparison.Fingerprint(new
        {
            Offer = ReadinessVersion(offer, readiness),
            Recipient = recipient?.Version,
            Fields = fields
        });
        return new(version, readiness, recipient, blockers);
    }

    private static string ReadinessVersion(Offer offer, OfferFinalizationReadinessDto readiness) =>
        PurchaseComparison.Fingerprint(new
        {
            offer.Id,
            offer.RowVersion,
            readiness.CommercialTotals,
            readiness.RequiredPricingComplete,
            readiness.OptionalPricingComplete,
            Warnings = readiness.Warnings.Order(StringComparer.Ordinal).ToArray(),
            Blockers = readiness.BlockingReasons.Order(StringComparer.Ordinal).ToArray()
        });

    public async Task<OfferDetailsDto> GetByIdAsync(
        Guid siteId,
        Guid offerId,
        CancellationToken cancellationToken)
    {
        var offer = await dbContext.Offers
            .AsNoTrackingWithIdentityResolution()
            .Include(item => item.Site)
            .Include(item => item.ManualItems)
            .Include(item => item.Activities)
            .ThenInclude(activity => activity.Sections)
            .ThenInclude(section => section.ProductRequirements)
            .ThenInclude(requirement => requirement.ProductLine)
            .AsSplitQuery()
            .SingleOrDefaultAsync(
                item => item.Id == offerId && item.SiteId == siteId,
                cancellationToken);
        if (offer is null)
        {
            throw new NotFoundException(nameof(Offer), offerId.ToString());
        }

        return OfferDetailsDto.From(offer);
    }

    public async Task<IReadOnlyList<OfferActivityCatalogNodeDto>> GetActivityCatalogAsync(
        OfferActivityCatalogQuery request,
        CancellationToken cancellationToken)
    {
        var selectedActivityIds = await dbContext.Offers
            .AsNoTracking()
            .Where(offer => offer.Id == request.OfferId && offer.SiteId == request.SiteId)
            .SelectMany(offer => offer.Activities)
            .Select(activity => activity.SourceActivityId)
            .ToListAsync(cancellationToken);
        if (!await OfferExistsAsync(request.SiteId, request.OfferId, cancellationToken))
        {
            throw new NotFoundException(nameof(Offer), request.OfferId.ToString());
        }

        var nodes = await dbContext.ActivityCatalogNodes
            .AsNoTracking()
            .OrderBy(node => node.ParentFolderId)
            .ThenBy(node => node.SortOrder)
            .ThenBy(node => node.Name)
            .ToListAsync(cancellationToken);
        var normalizedSearch = NormalizeSearch(request.SearchTerm);
        if (normalizedSearch.Length > 0)
        {
            var includedIds = SelectSearchNodes(nodes, normalizedSearch);
            nodes = nodes.Where(node => includedIds.Contains(node.Id)).ToList();
        }

        var selected = selectedActivityIds.ToHashSet();
        return nodes.Select(node => node switch
            {
                Activity activity => new OfferActivityCatalogNodeDto(
                    activity.Id,
                    "activity",
                    activity.ParentFolderId,
                    activity.Name,
                    activity.SortOrder,
                    activity.NumberId,
                    activity.Status.ToString(),
                    selected.Contains(activity.Id)),
                _ => new OfferActivityCatalogNodeDto(
                    node.Id,
                    "folder",
                    node.ParentFolderId,
                    node.Name,
                    node.SortOrder,
                    null,
                    null,
                    false)
            })
            .ToList();
    }

    public async Task<OfferActivityCandidateDto> GetActivityCandidateAsync(
        Guid siteId,
        Guid offerId,
        Guid activityId,
        CancellationToken cancellationToken)
    {
        var offer = await dbContext.Offers
            .AsNoTracking()
            .Include(current => current.Activities)
            .SingleOrDefaultAsync(
                current => current.Id == offerId && current.SiteId == siteId,
                cancellationToken);
        if (offer is null)
        {
            throw new NotFoundException(nameof(Offer), offerId.ToString());
        }

        EnsureDraft(offer);
        if (offer.Activities.Any(selected => selected.SourceActivityId == activityId))
        {
            throw new OfferConflictException(
                "The activity is already included in this offer.");
        }

        var activity = await dbContext.ActivityCatalogNodes
            .OfType<Activity>()
            .AsNoTracking()
            .Include(current => current.RequirementSections)
            .SingleOrDefaultAsync(current => current.Id == activityId, cancellationToken);
        if (activity is null)
        {
            throw new NotFoundException(nameof(Activity), activityId.ToString());
        }

        if (activity.Status != ActivityStatus.Active)
        {
            throw new OfferConflictException(
                "Only active activities can be added to an offer.");
        }

        return new OfferActivityCandidateDto(
            activity.Id,
            activity.NumberId,
            activity.Name,
            activity.Description,
            activity.RequirementSections
                .OrderBy(section => section.SortOrder)
                .ThenBy(section => section.Id)
                .Select(section => new OfferActivityCandidateSectionDto(
                    section.Id,
                    section.Name,
                    section.BasisQuantity,
                    section.MeasurementUnit.ToCode(),
                    section.SortOrder))
                .ToList());
    }

    public async Task<PagedResult<OfferSummaryDto>> GetBySiteAsync(
        SiteOffersQuery request,
        CancellationToken cancellationToken)
    {
        var siteExists = await dbContext.Sites
            .AsNoTracking()
            .AnyAsync(site => site.Id == request.SiteId, cancellationToken);
        if (!siteExists)
        {
            throw new NotFoundException(nameof(Site), request.SiteId.ToString());
        }

        var result = await dbContext.Offers
            .AsNoTracking()
            .Where(offer => offer.SiteId == request.SiteId && offer.RevisionProposalId == null)
            .ToPagedResultAsync<Offer, Offer, SiteOffersQuery>(
                request,
                SiteOffersQuery.Table,
                query => query,
                cancellationToken);

        var offerIds = result.Items.Select(offer => offer.Id).ToArray();
        if (offerIds.Length == 0)
        {
            return new PagedResult<OfferSummaryDto>([], result.FilteredCount, result.TotalCount);
        }

        var family = await (
            from root in dbContext.Proposals.AsNoTracking()
            where root.SiteId == request.SiteId && root.RevisionNumber == 1 && offerIds.Contains(root.SourceOfferId)
            join revision in dbContext.Proposals.AsNoTracking()
                on new { root.SiteId, root.NumberId } equals new { revision.SiteId, revision.NumberId }
            where revision.Status != ProposalStatus.Discarded
            select new
            {
                OfferId = root.SourceOfferId, revision.Id, revision.RevisionNumber, revision.Status,
                revision.IssuedAt, revision.Total, revision.CurrencyCode, revision.SourceOfferId, revision.PreviousProposalId,
                HasOpenRequest = dbContext.ProposalChangeRequests.Any(change =>
                    change.ProposalId == revision.Id && change.Status == ProposalChangeRequestStatus.Open)
            }).ToListAsync(cancellationToken);
        var families = family.ToLookup(revision => revision.OfferId);
        var estimateIds = offerIds.Where(id => !families.Contains(id)).ToArray();
        var offersForEstimates = estimateIds.Length == 0
            ? new Dictionary<Guid, Offer>()
            : await dbContext.Offers.AsNoTrackingWithIdentityResolution()
                .Where(offer => estimateIds.Contains(offer.Id))
                .Include(offer => offer.Activities).ThenInclude(activity => activity.Sections)
                    .ThenInclude(section => section.ProductRequirements)
                .Include(offer => offer.ProductLines).ThenInclude(line => line.PriceSelection)
                .Include(offer => offer.ManualItems)
                .AsSplitQuery().ToDictionaryAsync(offer => offer.Id, cancellationToken);

        var rows = result.Items.Select(offer =>
        {
            var revisions = families[offer.Id];
            var current = revisions.Where(revision => revision.IssuedAt.HasValue)
                .MaxBy(revision => revision.RevisionNumber)
                ?? revisions.SingleOrDefault(revision => revision.RevisionNumber == 1);
            var row = OfferSummaryDto.From(offer);
            if (current is not null)
            {
                var draft = revisions.SingleOrDefault(revision => revision.RevisionNumber > 1 && revision.Status == ProposalStatus.Draft);
                return row with
                {
                    ExactAmount = ExactCommercialTotalsDto.FormatAmount(current.Total),
                    CurrencyCode = current.CurrencyCode,
                    CurrentProposalId = current.Id,
                    CurrentProposalStatus = current.Status.ToString(),
                    HasOpenChangeRequest = current.HasOpenRequest,
                    ActiveRevisionDraftId = draft?.Id,
                    ActiveRevisionOfferId = draft?.PreviousProposalId is not null ? draft.SourceOfferId : null
                };
            }

            if (!offersForEstimates.TryGetValue(offer.Id, out var savedOffer)) return row;
            var readiness = OfferFinalizationReadiness.Evaluate(savedOffer, new HashSet<Guid>(), 0);
            return row with
            {
                ExactAmount = ExactCommercialTotalsDto.FormatAmount(readiness.CommercialTotals.CombinedOfferTotal),
                IsPartialAmount = !readiness.RequiredPricingComplete || !readiness.OptionalPricingComplete
                    || !readiness.CommercialTotals.ActivityPricingComplete || !readiness.CommercialTotals.ProductPricingComplete
            };
        }).ToList();
        return new PagedResult<OfferSummaryDto>(rows, result.FilteredCount, result.TotalCount);
    }

    private static void EnsureOrdinaryOffer(Offer offer)
    {
        if (offer.RevisionProposalId.HasValue)
        {
            throw new OfferConflictException("Manage this Offer from its Proposal revision draft.");
        }
    }

    internal async Task<Offer> LoadFinalizationOfferAsync(
        Guid siteId,
        Guid offerId,
        bool tracked,
        CancellationToken cancellationToken)
    {
        var query = dbContext.Offers
            .Include(offer => offer.Site).ThenInclude(site => site.PrimaryClientUser)
            .Include(offer => offer.RetailerComparisons)
            .Include(offer => offer.Activities)
            .ThenInclude(activity => activity.Sections)
            .ThenInclude(section => section.ProductRequirements)
            .Include(offer => offer.ProductLines)
            .ThenInclude(line => line.PriceSelection)
            .Include(offer => offer.ProductLines)
            .ThenInclude(line => line.OfferProductRequirement)
            .Include(offer => offer.ManualItems)
            .AsSplitQuery();
        var offer = await (tracked
                ? query
                : query.AsNoTrackingWithIdentityResolution())
            .SingleOrDefaultAsync(
                item => item.Id == offerId && item.SiteId == siteId,
                cancellationToken);
        return offer ?? throw new NotFoundException(nameof(Offer), offerId.ToString());
    }

    internal async Task<OfferFinalizationReadinessDto> EvaluateReadinessAsync(
        Offer offer,
        CancellationToken cancellationToken)
    {
        var selections = offer.ProductLines
            .Where(line => line.PriceSelection is not null)
            .Select(line => new
            {
                LineId = line.Id,
                ListingId = line.PriceSelection!.RetailerListingId,
                ObservationId = line.PriceSelection!.RetailerPriceObservationId
            })
            .ToList();
        var listingIds = selections.Select(item => item.ListingId).Distinct().ToList();
        var latest = await dbContext.RetailerListings
            .AsNoTracking()
            .Where(listing => listingIds.Contains(listing.Id))
            .Select(listing => new
            {
                ListingId = listing.Id,
                LatestObservationId = listing.PriceObservations
                    .OrderByDescending(observation => observation.ObservedAt)
                    .ThenByDescending(observation => observation.RecordedAt)
                    .ThenByDescending(observation => observation.Id)
                    .Select(observation => observation.Id)
                    .FirstOrDefault()
            })
            .ToListAsync(cancellationToken);
        var latestByListingId = latest.ToDictionary(
            item => item.ListingId,
            item => item.LatestObservationId);
        var linesWithNewerObservations = selections
            .Where(item => latestByListingId.TryGetValue(item.ListingId, out var latestId)
                && latestId != Guid.Empty
                && latestId != item.ObservationId)
            .Select(item => item.LineId)
            .ToHashSet();
        var unfinishedOnlinePriceCollectionRunCount = await dbContext
            .RetailerPriceCollectionRuns
            .CountAsync(
                run => run.OfferId == offer.Id
                    && (run.Status == RetailerPriceCollectionRunStatus.Queued
                        || run.Status == RetailerPriceCollectionRunStatus.Running),
                cancellationToken);
        return OfferFinalizationReadiness.Evaluate(
            offer,
            linesWithNewerObservations,
            unfinishedOnlinePriceCollectionRunCount);
    }

    private async Task<Offer> GetTrackedOfferAsync(
        Guid siteId,
        Guid offerId,
        CancellationToken cancellationToken)
    {
        var offer = await dbContext.Offers
            .SingleOrDefaultAsync(
                item => item.Id == offerId && item.SiteId == siteId,
                cancellationToken);

        return offer ?? throw new NotFoundException(nameof(Offer), offerId.ToString());
    }

    private async Task<Offer> LoadManualItemsForMutationAsync(
        Guid siteId, Guid offerId, CancellationToken cancellationToken)
    {
        var offer = await dbContext.Offers
            .Include(item => item.ManualItems)
            .SingleOrDefaultAsync(item => item.Id == offerId && item.SiteId == siteId, cancellationToken)
            ?? throw new NotFoundException(nameof(Offer), offerId.ToString());
        EnsureDraft(offer);
        return offer;
    }

    private static OfferManualItem FindManualItem(Offer offer, Guid itemId) =>
        offer.ManualItems.SingleOrDefault(item => item.Id == itemId)
            ?? throw new NotFoundException(nameof(OfferManualItem), itemId.ToString());

    private async Task<Offer> GetTrackedOfferGraphAsync(
        Guid siteId,
        Guid offerId,
        CancellationToken cancellationToken)
    {
        var offer = await dbContext.Offers
            .Include(current => current.Activities)
            .ThenInclude(activity => activity.Sections)
            .ThenInclude(section => section.ProductRequirements)
            .ThenInclude(requirement => requirement.ProductLine)
            .Include(current => current.ProductLines)
            .ThenInclude(line => line.PriceSelection)
            .AsSplitQuery()
            .SingleOrDefaultAsync(
                current => current.Id == offerId && current.SiteId == siteId,
                cancellationToken);

        return offer ?? throw new NotFoundException(nameof(Offer), offerId.ToString());
    }

    private Task<bool> OfferExistsAsync(
        Guid siteId,
        Guid offerId,
        CancellationToken cancellationToken) =>
        dbContext.Offers.AsNoTracking().AnyAsync(
            offer => offer.Id == offerId && offer.SiteId == siteId,
            cancellationToken);

    private static Dictionary<Guid, decimal> ValidateSourceMeasurements(
        IReadOnlyCollection<ActivityRequirementSection> sections,
        IReadOnlyList<OfferSectionMeasurementInput> inputs)
    {
        var measurements = inputs.ToDictionary(input => input.SectionId, input => input.RequestedMeasurement);
        if (measurements.Count != sections.Count
            || sections.Any(section => !measurements.ContainsKey(section.Id)))
        {
            ThrowMeasurementValidation(
                "Supply exactly one requested measurement for every current activity section.");
        }

        return measurements;
    }

    private static Dictionary<Guid, decimal> ValidateOfferMeasurements(
        IReadOnlyCollection<OfferActivitySection> sections,
        IReadOnlyList<OfferSectionMeasurementInput> inputs)
    {
        var measurements = inputs.ToDictionary(input => input.SectionId, input => input.RequestedMeasurement);
        if (measurements.Count != sections.Count
            || sections.Any(section => !measurements.ContainsKey(section.Id)))
        {
            ThrowMeasurementValidation(
                "Supply exactly one requested measurement for every selected activity section.");
        }

        return measurements;
    }

    private static Dictionary<Guid, (ActivityPricingMode? PricingMode, decimal? PriceAmount)>
        ValidateOfferSectionPricing(
            IReadOnlyCollection<OfferActivitySection> sections,
            IReadOnlyList<OfferSectionPricingInput> inputs)
    {
        var pricing = inputs.ToDictionary(
            input => input.SectionId,
            input =>
            {
                ActivityPricingMode? mode = null;
                if (input.PricingMode is not null)
                {
                    if (!ActivityPricingModeCodes.TryParse(input.PricingMode, out var parsed))
                    {
                        ThrowPricingValidation(
                            "PricingMode must be fixed, per-measurement, free, or null.");
                    }
                    mode = parsed;
                }

                return (mode, input.PriceAmount);
            });
        if (pricing.Count != sections.Count
            || sections.Any(section => !pricing.ContainsKey(section.Id)))
        {
            ThrowPricingValidation(
                "Supply exactly one pricing entry for every selected activity section.");
        }

        return pricing;
    }

    private static void ThrowMeasurementValidation(string message) =>
        throw new ValidationException(
            [new ValidationFailure("SectionMeasurements", message)]);

    private static void ThrowPricingValidation(string message) =>
        throw new ValidationException(
            [new ValidationFailure("SectionPricing", message)]);

    private static void EnsureDraft(Offer offer)
    {
        if (offer.Status != OfferStatus.Draft)
        {
            throw new OfferConflictException("Only draft offers can be edited.");
        }
    }

    private static string NormalizeSearch(string? value) =>
        string.Join(
                " ",
                (value ?? string.Empty)
                    .Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries))
            .ToUpperInvariant();

    private static HashSet<Guid> SelectSearchNodes(
        IReadOnlyCollection<ActivityCatalogNode> nodes,
        string normalizedSearch)
    {
        var nodesById = nodes.ToDictionary(node => node.Id);
        var included = new HashSet<Guid>();
        foreach (var activity in nodes.OfType<Activity>().Where(activity =>
                     activity.NormalizedName.Contains(normalizedSearch)
                     || activity.NumberId.ToString().Contains(normalizedSearch)))
        {
            included.Add(activity.Id);
            var parentId = activity.ParentFolderId;
            var visited = new HashSet<Guid>();
            while (parentId.HasValue
                   && visited.Add(parentId.Value)
                   && nodesById.TryGetValue(parentId.Value, out var parent))
            {
                included.Add(parent.Id);
                parentId = parent.ParentFolderId;
            }
        }

        return included;
    }

    private async Task ExecuteMutationAsync(
        Func<Task> mutation,
        string conflictMessage,
        CancellationToken cancellationToken)
    {
        await ExecuteMutationAsync(
            async () =>
            {
                await mutation();
                return true;
            },
            conflictMessage,
            cancellationToken);
    }

    private async Task<TResult> ExecuteMutationAsync<TResult>(
        Func<Task<TResult>> mutation,
        string conflictMessage,
        CancellationToken cancellationToken)
    {
        await using var transaction = await dbContext.Database.BeginTransactionAsync(
            IsolationLevel.Serializable,
            cancellationToken);
        try
        {
            var result = await mutation();
            await dbContext.SaveChangesAsync(cancellationToken);
            await transaction.CommitAsync(cancellationToken);
            return result;
        }
        catch (DbUpdateException exception)
        {
            throw new OfferConflictException(conflictMessage, exception);
        }
        catch (SqlException exception) when (exception.Number is 1205 or 1222)
        {
            throw new OfferConflictException(conflictMessage, exception);
        }
        catch
        {
            await transaction.RollbackAsync(CancellationToken.None);
            throw;
        }
    }

    private void SetAuditValues(Offer offer, bool isNew)
    {
        var now = DateTimeOffset.UtcNow;
        var userId = user.Id ?? throw new UnauthorizedAccessException();
        if (isNew)
        {
            offer.Created = now;
            offer.CreatedBy = userId;
        }

        offer.LastModified = now;
        offer.LastModifiedBy = userId;
    }
}
