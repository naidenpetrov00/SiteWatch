using Api.SeedWork;
using Application.Offers;
using Application.Offers.Commands;
using Application.Offers.Finalization;
using Application.Offers.Queries;
using Application.Offers.Pricing;
using Application.Proposals;
using Application.RetailerPriceCollections;
using Application.Products.Queries;
using Application.SeedWork.Models;
using Application.SeedWork.Interfaces;
using Application.SeedWork.Security;
using MediatR;
using Microsoft.AspNetCore.Http.HttpResults;

namespace Api.Endpoints;

public sealed class Offers : EndpointGroupBase
{
    internal sealed class ManualItemRequestMetadata
    {
    }

    public override void Map(WebApplication app)
    {
        var group = app
            .MapGroup("/sites/{siteId:guid}/offers")
            .RequireAuthorization(AuthorizationPolicies.Administrator)
            .WithTags("Offers");

        group.MapPost(string.Empty, CreateOffer)
            .WithName("CreateSiteOffer")
            .WithSummary("Create a draft offer for a site")
            .Produces<OfferCreatedResponse>(StatusCodes.Status201Created)
            .Produces(StatusCodes.Status404NotFound);
        group.MapGet(string.Empty, GetSiteOffers)
            .WithName("GetSiteOffers")
            .WithSummary("Get a filtered and paged list of offers for a site")
            .Produces<PagedResult<OfferSummaryDto>>(StatusCodes.Status200OK)
            .ProducesValidationProblem()
            .Produces(StatusCodes.Status404NotFound);
        group.MapGet("/{offerId:guid}", GetOffer)
            .WithName("GetSiteOffer")
            .WithSummary("Get an offer in the context of its site")
            .Produces<OfferDetailsDto>(StatusCodes.Status200OK)
            .Produces(StatusCodes.Status404NotFound);
        group.MapPost("/{offerId:guid}/manual-items", AddManualItem)
            .WithName("AddOfferManualItem")
            .WithSummary("Add a manually priced activity or product to a draft Offer")
            .WithMetadata(new ManualItemRequestMetadata())
            .Produces<OfferManualItemDto>(StatusCodes.Status201Created)
            .ProducesValidationProblem()
            .Produces(StatusCodes.Status404NotFound)
            .Produces(StatusCodes.Status409Conflict);
        group.MapPut("/{offerId:guid}/manual-items/{itemId:guid}", UpdateManualItem)
            .WithName("UpdateOfferManualItem")
            .WithSummary("Replace a manual item in a draft Offer")
            .WithMetadata(new ManualItemRequestMetadata())
            .Produces(StatusCodes.Status204NoContent)
            .ProducesValidationProblem()
            .Produces(StatusCodes.Status404NotFound)
            .Produces(StatusCodes.Status409Conflict);
        group.MapDelete("/{offerId:guid}/manual-items/{itemId:guid}", RemoveManualItem)
            .WithName("RemoveOfferManualItem")
            .WithSummary("Remove a manual item from a draft Offer")
            .Produces(StatusCodes.Status204NoContent)
            .Produces(StatusCodes.Status404NotFound)
            .Produces(StatusCodes.Status409Conflict);
        group.MapGet("/{offerId:guid}/activity-catalog", GetActivityCatalog)
            .WithName("GetOfferActivityCatalog")
            .WithSummary("Browse or search the Activity Catalog for an Offer")
            .Produces<IReadOnlyList<OfferActivityCatalogNodeDto>>(StatusCodes.Status200OK)
            .ProducesValidationProblem()
            .Produces(StatusCodes.Status404NotFound);
        group.MapGet(
                "/{offerId:guid}/activity-catalog/{activityId:guid}",
                GetActivityCandidate)
            .WithName("GetOfferActivityCandidate")
            .WithSummary("Load an active Activity Catalog item before adding it to an Offer")
            .Produces<OfferActivityCandidateDto>(StatusCodes.Status200OK)
            .Produces(StatusCodes.Status404NotFound)
            .Produces(StatusCodes.Status409Conflict);
        group.MapPost("/{offerId:guid}/activities", AddActivity)
            .WithName("AddOfferActivity")
            .WithSummary("Add an Activity Catalog snapshot to a draft Offer")
            .Produces<OfferActivityCreatedResponse>(StatusCodes.Status201Created)
            .ProducesValidationProblem()
            .Produces(StatusCodes.Status404NotFound)
            .Produces(StatusCodes.Status409Conflict);
        group.MapDelete(
                "/{offerId:guid}/activities/{offerActivityId:guid}",
                RemoveActivity)
            .WithName("RemoveOfferActivity")
            .WithSummary("Remove a selected activity from a draft Offer")
            .Produces(StatusCodes.Status204NoContent)
            .Produces(StatusCodes.Status404NotFound)
            .Produces(StatusCodes.Status409Conflict);
        group.MapPut(
                "/{offerId:guid}/activities/{offerActivityId:guid}/section-measurements",
                UpdateActivityMeasurements)
            .WithName("UpdateOfferActivityMeasurements")
            .WithSummary("Replace every section measurement for a selected Offer activity")
            .Produces(StatusCodes.Status204NoContent)
            .ProducesValidationProblem()
            .Produces(StatusCodes.Status404NotFound)
            .Produces(StatusCodes.Status409Conflict);
        group.MapGet(
                "/{offerId:guid}/requirements/{offerRequirementId:guid}/product-candidates",
                GetRequirementProductCandidates)
            .WithName("GetOfferRequirementProductCandidates")
            .WithSummary("Search active Products matching an Offer Product Requirement")
            .Produces<IReadOnlyList<ProductLookupDto>>(StatusCodes.Status200OK)
            .ProducesValidationProblem()
            .Produces(StatusCodes.Status404NotFound)
            .Produces(StatusCodes.Status409Conflict);
        group.MapPut(
                "/{offerId:guid}/requirements/{offerRequirementId:guid}/product-line",
                SelectRequirementProduct)
            .WithName("SelectOfferRequirementProduct")
            .WithSummary("Select or replace the Product for an Offer Product Requirement")
            .Produces<OfferProductLineDto>(StatusCodes.Status200OK)
            .ProducesValidationProblem()
            .Produces(StatusCodes.Status404NotFound)
            .Produces(StatusCodes.Status409Conflict);
        group.MapDelete(
                "/{offerId:guid}/requirements/{offerRequirementId:guid}/product-line",
                ClearRequirementProduct)
            .WithName("ClearOfferRequirementProduct")
            .WithSummary("Clear the Product selected for an Offer Product Requirement")
            .Produces(StatusCodes.Status204NoContent)
            .Produces(StatusCodes.Status404NotFound)
            .Produces(StatusCodes.Status409Conflict);
        group.MapPut(
                "/{offerId:guid}/activities/{offerActivityId:guid}/section-pricing",
                UpdateActivitySectionPricing)
            .WithName("UpdateOfferActivitySectionPricing")
            .WithSummary("Replace pricing for every section of a selected Offer activity")
            .Produces(StatusCodes.Status204NoContent)
            .ProducesValidationProblem()
            .Produces(StatusCodes.Status404NotFound)
            .Produces(StatusCodes.Status409Conflict);
        group.MapPut("/{offerId:guid}", UpdateOfferMetadata)
            .WithName("UpdateSiteOfferMetadata")
            .WithSummary("Update the editable metadata of a draft offer")
            .Produces(StatusCodes.Status204NoContent)
            .ProducesValidationProblem()
            .Produces(StatusCodes.Status404NotFound)
            .Produces(StatusCodes.Status409Conflict);
        group.MapGet("/{offerId:guid}/readiness", GetFinalizationReadiness)
            .WithName("GetOfferFinalizationReadiness")
            .WithSummary("Check whether an Offer is ready to be finalized")
            .Produces<OfferFinalizationReadinessDto>(StatusCodes.Status200OK)
            .ProducesValidationProblem()
            .Produces(StatusCodes.Status404NotFound);
        group.MapPost("/{offerId:guid}/proposal-review", ReviewInitialProposal)
            .WithName("ReviewInitialSiteProposal")
            .WithSummary("Review the saved offer, primary recipient and proposed terms")
            .Produces<InitialProposalReviewDto>()
            .ProducesValidationProblem()
            .Produces(StatusCodes.Status404NotFound)
            .Produces(StatusCodes.Status409Conflict);
        group.MapPatch("/{offerId:guid}/finalize", FinalizeOffer)
            .WithName("FinalizeSiteOffer")
            .WithSummary("Permanently finalize a ready draft Offer")
            .Produces(StatusCodes.Status204NoContent)
            .ProducesValidationProblem()
            .Produces(StatusCodes.Status404NotFound)
            .Produces(StatusCodes.Status409Conflict);
        group.MapPatch("/{offerId:guid}/archive", ArchiveOffer)
            .WithName("ArchiveSiteOffer")
            .WithSummary("Archive an offer without deleting it")
            .Produces(StatusCodes.Status204NoContent)
            .Produces(StatusCodes.Status404NotFound)
            .Produces(StatusCodes.Status409Conflict);
        group.MapGet("/{offerId:guid}/pricing", GetPricingMatrix)
            .WithName("GetOfferPricingMatrix")
            .WithSummary("Get the Product-by-Retailer pricing matrix for an Offer")
            .Produces<OfferPricingMatrixDto>(StatusCodes.Status200OK)
            .Produces(StatusCodes.Status404NotFound);
        group.MapPost("/{offerId:guid}/pricing/comparison", async (
                Guid siteId, Guid offerId, DraftPricingReviewRequest request, IOfferPricingService pricing,
                CancellationToken token) =>
                TypedResults.Ok(await pricing.ReviewDraftPricesAsync(siteId, offerId, request, token)))
            .WithName("ReviewDraftSupplierPrices")
            .WithSummary("Review catalogue supplier prices and purchase estimates for a draft Offer")
            .Produces(400).Produces(404).ProducesProblem(409);
        group.MapPut("/{offerId:guid}/pricing/comparison", async (
                Guid siteId, Guid offerId, ApplyDraftPricingRequest request, IOfferPricingService pricing,
                CancellationToken token) =>
            {
                await pricing.ApplyDraftPricesAsync(siteId, offerId, request, token);
                return TypedResults.NoContent();
            })
            .WithName("ApplyDraftSupplierPrices")
            .WithSummary("Apply the checked price changes from an unchanged draft review")
            .Produces(400).Produces(404).ProducesProblem(409);
        group.MapPut("/{offerId:guid}/discounts", UpdateDiscounts)
            .WithName("UpdateOfferDiscounts")
            .WithSummary("Replace both category-wide discounts on a draft Offer")
            .Produces(StatusCodes.Status204NoContent)
            .ProducesValidationProblem()
            .Produces(StatusCodes.Status404NotFound)
            .Produces(StatusCodes.Status409Conflict);
        group.MapGet(
                "/{offerId:guid}/pricing/online-price-collections/options",
                GetOnlinePriceCollectionOptions)
            .WithName("GetOfferOnlinePriceCollectionOptions")
            .WithSummary("Get server-derived online price collection choices for a draft Offer")
            .Produces<OfferOnlinePriceCollectionOptionsDto>(StatusCodes.Status200OK)
            .Produces(StatusCodes.Status404NotFound)
            .Produces(StatusCodes.Status409Conflict);
        group.MapPost(
                "/{offerId:guid}/pricing/online-price-collection-runs",
                StartOnlinePriceCollectionRuns)
            .WithName("StartOfferOnlinePriceCollectionRuns")
            .WithSummary("Start one durable offer-scoped price collection run per selected company")
            .Produces<OfferOnlinePriceCollectionStartResponseDto>(StatusCodes.Status200OK)
            .Produces<OfferOnlinePriceCollectionStartResponseDto>(StatusCodes.Status202Accepted)
            .ProducesValidationProblem()
            .Produces(StatusCodes.Status404NotFound)
            .Produces(StatusCodes.Status409Conflict);
        group.MapGet(
                "/{offerId:guid}/pricing/online-price-collection-runs",
                GetOnlinePriceCollectionRuns)
            .WithName("GetOfferOnlinePriceCollectionRuns")
            .WithSummary("Get recent durable price collection runs admitted from an Offer")
            .Produces<IReadOnlyList<RetailerPriceCollectionRunSummaryDto>>(StatusCodes.Status200OK)
            .ProducesValidationProblem()
            .Produces(StatusCodes.Status404NotFound);
        group.MapPost("/{offerId:guid}/pricing/retailers", AddPricingRetailer)
            .WithName("AddOfferPricingRetailer")
            .WithSummary("Add an active Retailer to a draft Offer comparison matrix")
            .Produces<OfferPricingMatrixDto>(StatusCodes.Status201Created)
            .ProducesValidationProblem()
            .Produces(StatusCodes.Status404NotFound)
            .Produces(StatusCodes.Status409Conflict);
        group.MapDelete(
                "/{offerId:guid}/pricing/retailers/{retailerId:guid}",
                RemovePricingRetailer)
            .WithName("RemoveOfferPricingRetailer")
            .WithSummary("Remove an unused Retailer from a draft Offer comparison matrix")
            .Produces(StatusCodes.Status204NoContent)
            .Produces(StatusCodes.Status404NotFound)
            .Produces(StatusCodes.Status409Conflict);
        group.MapPut(
                "/{offerId:guid}/pricing/products/{offerProductLineId:guid}/retailers/{retailerId:guid}/current-price",
                RecordManualPrice)
            .WithName("RecordManualOfferRetailerPrice")
            .WithSummary("Record the current manual EUR price for an Offer matrix cell")
            .Produces<OfferRetailerPriceCellDto>(StatusCodes.Status200OK)
            .ProducesValidationProblem()
            .Produces(StatusCodes.Status404NotFound)
            .Produces(StatusCodes.Status409Conflict);
        group.MapPut(
                "/{offerId:guid}/pricing/products/{offerProductLineId:guid}/selection",
                SelectProductPrice)
            .WithName("SelectOfferProductPrice")
            .WithSummary("Snapshot the latest selected Retailer price for an Offer Product")
            .Produces<OfferPricingProductRowDto>(StatusCodes.Status200OK)
            .ProducesValidationProblem()
            .Produces(StatusCodes.Status404NotFound)
            .Produces(StatusCodes.Status409Conflict);
        group.MapDelete(
                "/{offerId:guid}/pricing/products/{offerProductLineId:guid}/selection",
                ClearProductPrice)
            .WithName("ClearOfferProductPrice")
            .WithSummary("Clear the selected price snapshot for a draft Offer Product")
            .Produces(StatusCodes.Status204NoContent)
            .Produces(StatusCodes.Status404NotFound)
            .Produces(StatusCodes.Status409Conflict);
    }

    private static async Task<Created<OfferCreatedResponse>> CreateOffer(
        IMediator mediator,
        Guid siteId,
        CancellationToken cancellationToken)
    {
        var offerId = await mediator.Send(
            new CreateOfferCommand { SiteId = siteId },
            cancellationToken);
        return TypedResults.Created(
            $"/sites/{siteId}/offers/{offerId}",
            new OfferCreatedResponse(offerId));
    }

    private static async Task<Ok<PagedResult<OfferSummaryDto>>> GetSiteOffers(
        IMediator mediator,
        [AsParameters] SiteOffersQuery query,
        CancellationToken cancellationToken)
    {
        return TypedResults.Ok(await mediator.Send(query, cancellationToken));
    }

    private static async Task<Ok<OfferDetailsDto>> GetOffer(
        IMediator mediator,
        Guid siteId,
        Guid offerId,
        CancellationToken cancellationToken) =>
        TypedResults.Ok(await mediator.Send(
            new OfferByIdQuery(siteId, offerId),
            cancellationToken));

    private static async Task<Ok<IReadOnlyList<OfferActivityCatalogNodeDto>>>
        GetActivityCatalog(
            IMediator mediator,
            Guid siteId,
            Guid offerId,
            string? searchTerm,
            CancellationToken cancellationToken) =>
        TypedResults.Ok(await mediator.Send(
            new OfferActivityCatalogQuery
            {
                SiteId = siteId,
                OfferId = offerId,
                SearchTerm = searchTerm
            },
            cancellationToken));

    private static async Task<Ok<OfferActivityCandidateDto>> GetActivityCandidate(
        IMediator mediator,
        Guid siteId,
        Guid offerId,
        Guid activityId,
        CancellationToken cancellationToken) =>
        TypedResults.Ok(await mediator.Send(
            new OfferActivityCandidateQuery(siteId, offerId, activityId),
            cancellationToken));

    private static async Task<Created<OfferManualItemDto>> AddManualItem(
        IMediator mediator, Guid siteId, Guid offerId, OfferManualItemInput item,
        CancellationToken cancellationToken)
    {
        var created = await mediator.Send(new AddOfferManualItemCommand(siteId, offerId, item), cancellationToken);
        return TypedResults.Created($"/sites/{siteId}/offers/{offerId}", created);
    }

    private static async Task<NoContent> UpdateManualItem(
        IMediator mediator, Guid siteId, Guid offerId, Guid itemId, OfferManualItemInput item,
        CancellationToken cancellationToken)
    {
        await mediator.Send(new UpdateOfferManualItemCommand(siteId, offerId, itemId, item), cancellationToken);
        return TypedResults.NoContent();
    }

    private static async Task<NoContent> RemoveManualItem(
        IMediator mediator, Guid siteId, Guid offerId, Guid itemId, CancellationToken cancellationToken)
    {
        await mediator.Send(new RemoveOfferManualItemCommand(siteId, offerId, itemId), cancellationToken);
        return TypedResults.NoContent();
    }

    private static async Task<Created<OfferActivityCreatedResponse>> AddActivity(
        IMediator mediator,
        Guid siteId,
        Guid offerId,
        AddOfferActivityCommand command,
        CancellationToken cancellationToken)
    {
        command.SiteId = siteId;
        command.OfferId = offerId;
        var offerActivityId = await mediator.Send(command, cancellationToken);
        return TypedResults.Created(
            $"/sites/{siteId}/offers/{offerId}",
            new OfferActivityCreatedResponse(offerActivityId));
    }

    private static async Task<NoContent> RemoveActivity(
        IMediator mediator,
        Guid siteId,
        Guid offerId,
        Guid offerActivityId,
        CancellationToken cancellationToken)
    {
        await mediator.Send(
            new RemoveOfferActivityCommand(siteId, offerId, offerActivityId),
            cancellationToken);
        return TypedResults.NoContent();
    }

    private static async Task<NoContent> UpdateActivityMeasurements(
        IMediator mediator,
        Guid siteId,
        Guid offerId,
        Guid offerActivityId,
        UpdateOfferActivityMeasurementsCommand command,
        CancellationToken cancellationToken)
    {
        command.SiteId = siteId;
        command.OfferId = offerId;
        command.OfferActivityId = offerActivityId;
        await mediator.Send(command, cancellationToken);
        return TypedResults.NoContent();
    }

    private static async Task<NoContent> UpdateActivitySectionPricing(
        IMediator mediator,
        Guid siteId,
        Guid offerId,
        Guid offerActivityId,
        UpdateOfferActivitySectionPricingCommand command,
        CancellationToken cancellationToken)
    {
        command.SiteId = siteId;
        command.OfferId = offerId;
        command.OfferActivityId = offerActivityId;
        await mediator.Send(command, cancellationToken);
        return TypedResults.NoContent();
    }

    private static async Task<Ok<IReadOnlyList<ProductLookupDto>>>
        GetRequirementProductCandidates(
            IMediator mediator,
            Guid siteId,
            Guid offerId,
            Guid offerRequirementId,
            string? searchTerm,
            CancellationToken cancellationToken) =>
        TypedResults.Ok(await mediator.Send(
            new OfferRequirementProductCandidatesQuery(
                siteId,
                offerId,
                offerRequirementId,
                searchTerm),
            cancellationToken));

    private static async Task<Ok<OfferProductLineDto>> SelectRequirementProduct(
        IMediator mediator,
        Guid siteId,
        Guid offerId,
        Guid offerRequirementId,
        SelectOfferRequirementProductCommand command,
        CancellationToken cancellationToken)
    {
        command.SiteId = siteId;
        command.OfferId = offerId;
        command.OfferRequirementId = offerRequirementId;
        return TypedResults.Ok(await mediator.Send(command, cancellationToken));
    }

    private static async Task<NoContent> ClearRequirementProduct(
        IMediator mediator,
        Guid siteId,
        Guid offerId,
        Guid offerRequirementId,
        CancellationToken cancellationToken)
    {
        await mediator.Send(
            new ClearOfferRequirementProductCommand(siteId, offerId, offerRequirementId),
            cancellationToken);
        return TypedResults.NoContent();
    }

    private static async Task<NoContent> UpdateOfferMetadata(
        IMediator mediator,
        Guid siteId,
        Guid offerId,
        UpdateOfferMetadataCommand command,
        CancellationToken cancellationToken)
    {
        command.SiteId = siteId;
        command.OfferId = offerId;
        await mediator.Send(command, cancellationToken);
        return TypedResults.NoContent();
    }

    private static async Task<Ok<OfferFinalizationReadinessDto>>
        GetFinalizationReadiness(
            IMediator mediator,
            Guid siteId,
            Guid offerId,
            CancellationToken cancellationToken) =>
        TypedResults.Ok(await mediator.Send(
            new OfferFinalizationReadinessQuery(siteId, offerId),
            cancellationToken));

    private static async Task<Ok<InitialProposalReviewDto>> ReviewInitialProposal(
        IMediator mediator, Guid siteId, Guid offerId, InitialProposalFields fields, CancellationToken token) =>
        TypedResults.Ok(await mediator.Send(new InitialProposalReviewQuery(siteId, offerId, fields), token));

    /// <summary>Confirms the reviewed offer and, for proposal preparation, the reviewed fields.</summary>
    public sealed record FinalizeOfferRequest(string ReviewVersion, InitialProposalFields? ProposalFields);

    private static async Task<NoContent> FinalizeOffer(
        IMediator mediator,
        Guid siteId,
        Guid offerId,
        FinalizeOfferRequest? request,
        CancellationToken cancellationToken)
    {
        await mediator.Send(
            new FinalizeOfferCommand(siteId, offerId, request?.ReviewVersion, request?.ProposalFields),
            cancellationToken);
        return TypedResults.NoContent();
    }

    private static async Task<NoContent> ArchiveOffer(
        IMediator mediator,
        Guid siteId,
        Guid offerId,
        CancellationToken cancellationToken)
    {
        await mediator.Send(
            new ArchiveOfferCommand(siteId, offerId),
            cancellationToken);
        return TypedResults.NoContent();
    }

    private static async Task<Ok<OfferPricingMatrixDto>> GetPricingMatrix(
        IMediator mediator,
        Guid siteId,
        Guid offerId,
        CancellationToken cancellationToken) =>
        TypedResults.Ok(await mediator.Send(
            new OfferPricingMatrixQuery(siteId, offerId),
            cancellationToken));

    private static async Task<NoContent> UpdateDiscounts(
        IMediator mediator,
        Guid siteId,
        Guid offerId,
        UpdateOfferDiscountsCommand command,
        CancellationToken cancellationToken)
    {
        command.SiteId = siteId;
        command.OfferId = offerId;
        await mediator.Send(command, cancellationToken);
        return TypedResults.NoContent();
    }

    private static async Task<Ok<OfferOnlinePriceCollectionOptionsDto>>
        GetOnlinePriceCollectionOptions(
            IMediator mediator,
            Guid siteId,
            Guid offerId,
            CancellationToken cancellationToken) =>
        TypedResults.Ok(await mediator.Send(
            new OfferOnlinePriceCollectionOptionsQuery(siteId, offerId),
            cancellationToken));

    private static async Task<IResult> StartOnlinePriceCollectionRuns(
        IMediator mediator,
        Guid siteId,
        Guid offerId,
        StartOfferOnlinePriceCollectionCommand command,
        CancellationToken cancellationToken)
    {
        command.SiteId = siteId;
        command.OfferId = offerId;
        var response = await mediator.Send(command, cancellationToken);
        if (response.Outcomes.Any(outcome => outcome.Run is not null))
        {
            return TypedResults.Accepted(
                $"/sites/{siteId}/offers/{offerId}/pricing/online-price-collection-runs",
                response);
        }
        return TypedResults.Ok(response);
    }

    private static async Task<Ok<IReadOnlyList<RetailerPriceCollectionRunSummaryDto>>>
        GetOnlinePriceCollectionRuns(
            IMediator mediator,
            Guid siteId,
            Guid offerId,
            int limit = 25,
            CancellationToken cancellationToken = default) =>
        TypedResults.Ok(await mediator.Send(
            new OfferOnlinePriceCollectionRunsQuery(siteId, offerId, limit),
            cancellationToken));

    private static async Task<Created<OfferPricingMatrixDto>> AddPricingRetailer(
        IMediator mediator,
        Guid siteId,
        Guid offerId,
        AddOfferRetailerCommand command,
        CancellationToken cancellationToken)
    {
        command.SiteId = siteId;
        command.OfferId = offerId;
        var matrix = await mediator.Send(command, cancellationToken);
        return TypedResults.Created(
            $"/sites/{siteId}/offers/{offerId}/pricing/retailers/{command.RetailerId}",
            matrix);
    }

    private static async Task<NoContent> RemovePricingRetailer(
        IMediator mediator,
        Guid siteId,
        Guid offerId,
        Guid retailerId,
        CancellationToken cancellationToken)
    {
        await mediator.Send(
            new RemoveOfferRetailerCommand(siteId, offerId, retailerId),
            cancellationToken);
        return TypedResults.NoContent();
    }

    private static async Task<Ok<OfferRetailerPriceCellDto>> RecordManualPrice(
        IMediator mediator,
        Guid siteId,
        Guid offerId,
        Guid offerProductLineId,
        Guid retailerId,
        RecordManualRetailerPriceCommand command,
        CancellationToken cancellationToken)
    {
        command.SiteId = siteId;
        command.OfferId = offerId;
        command.OfferProductLineId = offerProductLineId;
        command.RetailerId = retailerId;
        return TypedResults.Ok(await mediator.Send(command, cancellationToken));
    }

    private static async Task<Ok<OfferPricingProductRowDto>> SelectProductPrice(
        IMediator mediator,
        Guid siteId,
        Guid offerId,
        Guid offerProductLineId,
        SelectOfferProductPriceCommand command,
        CancellationToken cancellationToken)
    {
        command.SiteId = siteId;
        command.OfferId = offerId;
        command.OfferProductLineId = offerProductLineId;
        return TypedResults.Ok(await mediator.Send(command, cancellationToken));
    }

    private static async Task<NoContent> ClearProductPrice(
        IMediator mediator,
        Guid siteId,
        Guid offerId,
        Guid offerProductLineId,
        CancellationToken cancellationToken)
    {
        await mediator.Send(
            new ClearOfferProductPriceCommand(siteId, offerId, offerProductLineId),
            cancellationToken);
        return TypedResults.NoContent();
    }

    /// <summary>Represents the identifier of a newly created offer.</summary>
    public sealed record OfferCreatedResponse(Guid Id);

    /// <summary>Represents the identifier of a selected Offer activity snapshot.</summary>
    public sealed record OfferActivityCreatedResponse(Guid Id);
}
