using Api.SeedWork;
using Api.Services;
using Application.Proposals;
using Application.SeedWork.Interfaces;
using Application.SeedWork.Security;
using MediatR;
using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.AspNetCore.WebUtilities;
using Microsoft.Net.Http.Headers;

namespace Api.Endpoints;

public sealed class Proposals : EndpointGroupBase
{
    private static readonly TimeSpan PdfAccessLifetime = TimeSpan.FromMinutes(5);

    public override void Map(WebApplication app)
    {
        var group = app
            .MapGroup("/sites/{siteId:guid}")
            .RequireAuthorization(AuthorizationPolicies.Administrator)
            .WithTags("Proposals");

        group.MapPost("/offers/{offerId:guid}/proposals", CreateProposal)
            .WithName("CreateOfferProposal")
            .WithSummary("Create the initial draft Proposal from a finalized Offer")
            .Produces<ProposalCreatedResponse>(StatusCodes.Status201Created)
            .ProducesValidationProblem()
            .Produces(StatusCodes.Status404NotFound)
            .Produces(StatusCodes.Status409Conflict);
        group.MapGet("/offers/{offerId:guid}/proposals", GetProposalHistory)
            .WithName("GetOfferProposalHistory")
            .WithSummary("Get Proposal revision history for an Offer")
            .Produces<IReadOnlyList<ProposalSummaryDto>>(StatusCodes.Status200OK)
            .Produces(StatusCodes.Status404NotFound);
        group.MapGet("/proposals/{proposalId:guid}", GetProposal)
            .WithName("GetProposal")
            .WithSummary("Get a Proposal commercial snapshot")
            .WithDescription("Includes the activity and material breakdown for issued versions.")
            .Produces<ProposalDetailsDto>(StatusCodes.Status200OK)
            .Produces(StatusCodes.Status404NotFound);
        group.MapPut("/proposals/{proposalId:guid}", UpdateProposalMetadata)
            .WithName("UpdateProposalMetadata")
            .WithSummary("Update editable metadata on a draft Proposal")
            .Produces(StatusCodes.Status204NoContent)
            .ProducesValidationProblem()
            .Produces(StatusCodes.Status404NotFound)
            .Produces(StatusCodes.Status409Conflict);
        group.MapPatch("/proposals/{proposalId:guid}/issue", IssueProposal)
            .WithName("IssueProposal")
            .WithSummary("Issue a Proposal after storing its immutable PDF")
            .Produces(StatusCodes.Status204NoContent)
            .ProducesValidationProblem()
            .Produces(StatusCodes.Status404NotFound)
            .Produces(StatusCodes.Status409Conflict);
        group.MapPost("/proposals/{proposalId:guid}/revisions", StartRevision)
            .WithName("StartProposalRevision")
            .WithSummary("Start or resume an editable Proposal revision")
            .Produces<ProposalCreatedResponse>(201).Produces(404).Produces(409);
        group.MapGet("/proposals/{proposalId:guid}/revision-review", ReviewRevision)
            .WithName("ReviewProposalRevision")
            .WithSummary("Review the current draft and request before issuing a revision")
            .Produces<ProposalRevisionReviewDto>().Produces(404).Produces(409);
        group.MapGet("/proposals/{proposalId:guid}/issue-review", ReviewIssue)
            .WithName("ReviewProposalIssue")
            .WithSummary("Review the saved proposal and issuing conditions")
            .Produces<ProposalIssueReviewDto>().Produces(404).Produces(409);
        group.MapPut("/proposals/{proposalId:guid}/change-request", LinkChangeRequest)
            .WithName("LinkProposalChangeRequest")
            .WithSummary("Link the current open change request to a revision draft")
            .Produces(204).Produces(404).Produces(409);
        group.MapPatch("/proposals/{proposalId:guid}/discard", DiscardRevision)
            .WithName("DiscardProposalRevision")
            .WithSummary("Discard an unpublished revision draft")
            .Produces(204).Produces(404).Produces(409);
        group.MapPatch("/proposals/{proposalId:guid}/change-requests/{requestId:guid}/clarification", ClarifyChanges)
            .WithName("ClarifyProposalChanges")
            .WithSummary("Reply to a change request and resolve it without issuing a revision")
            .Produces(204).ProducesValidationProblem().Produces(404).Produces(409);
        group.MapGet("/proposals/{proposalId:guid}/pdf-access", GetProposalPdfAccess)
            .WithName("GetProposalPdfAccess")
            .WithSummary("Get temporary administrator access to an issued Proposal PDF")
            .Produces<ProposalPdfAccessResponse>(StatusCodes.Status200OK)
            .Produces(StatusCodes.Status404NotFound)
            .Produces(StatusCodes.Status409Conflict);

        app.MapGet("/proposals/pdf", DownloadProposalPdf)
            .AllowAnonymous()
            .WithTags("Proposals")
            .WithName("DownloadProposalPdf")
            .WithSummary("Download an issued Proposal PDF using temporary access")
            .Produces(StatusCodes.Status200OK)
            .Produces(StatusCodes.Status404NotFound);

        var clientGroup = app
            .MapGroup("/client/sites/{siteId:guid}/proposals")
            .RequireAuthorization()
            .WithTags("Client Proposals");
        clientGroup.MapGet("", GetClientProposals)
            .WithName("GetClientProposals")
            .WithSummary("List client-visible Proposal revisions addressed to the current user")
            .Produces<IReadOnlyList<ClientProposalSummaryDto>>(StatusCodes.Status200OK);
        clientGroup.MapGet("/{proposalId:guid}", GetClientProposal)
            .WithName("GetClientProposal")
            .WithSummary("Get a Proposal snapshot addressed to the current user")
            .WithDescription("Includes the activity and material breakdown for the issued version.")
            .Produces<ClientProposalDetailsDto>(StatusCodes.Status200OK)
            .Produces(StatusCodes.Status404NotFound);
        clientGroup.MapPatch("/{proposalId:guid}/response", RespondToClientProposal)
            .WithName("RespondToClientProposal")
            .WithSummary("Accept or reject an eligible Proposal revision")
            .Produces<ClientProposalDetailsDto>(StatusCodes.Status200OK)
            .ProducesValidationProblem()
            .Produces(StatusCodes.Status404NotFound)
            .Produces(StatusCodes.Status409Conflict);
        clientGroup.MapPost("/{proposalId:guid}/change-requests", RequestChanges)
            .WithName("RequestProposalChanges")
            .WithSummary("Request changes to the current issued revision")
            .Produces<ClientProposalDetailsDto>(201).ProducesValidationProblem().Produces(404).Produces(409);
        clientGroup.MapPatch("/{proposalId:guid}/change-requests/{requestId:guid}/withdraw", WithdrawChanges)
            .WithName("WithdrawProposalChanges")
            .WithSummary("Withdraw an open change request for an issued revision")
            .Produces<ClientProposalDetailsDto>().Produces(404).Produces(409);
        clientGroup.MapGet("/{proposalId:guid}/pdf-access", GetClientProposalPdfAccess)
            .WithName("GetClientProposalPdfAccess")
            .WithSummary("Get recipient-bound temporary access to a Proposal PDF")
            .Produces<ProposalPdfAccessResponse>(StatusCodes.Status200OK)
            .Produces(StatusCodes.Status404NotFound);
        app.MapGet("/client/proposals/pdf", DownloadClientProposalPdf)
            .RequireAuthorization()
            .WithTags("Client Proposals")
            .WithName("DownloadClientProposalPdf")
            .WithSummary("Download a Proposal PDF using recipient-bound temporary access")
            .Produces(StatusCodes.Status200OK)
            .Produces(StatusCodes.Status404NotFound);
    }

    private static async Task<Created<ProposalCreatedResponse>> CreateProposal(
        IMediator mediator,
        Guid siteId,
        Guid offerId,
        CreateProposalRequest? request,
        CancellationToken cancellationToken)
    {
        var proposalId = await mediator.Send(
            new CreateProposalCommand(siteId, offerId, request?.RecipientVersion, request?.Fields),
            cancellationToken);
        return TypedResults.Created(
            $"/sites/{siteId}/proposals/{proposalId}",
            new ProposalCreatedResponse(proposalId));
    }

    private static async Task<Ok<IReadOnlyList<ProposalSummaryDto>>> GetProposalHistory(
        IMediator mediator,
        Guid siteId,
        Guid offerId,
        CancellationToken cancellationToken) =>
        TypedResults.Ok(await mediator.Send(
            new ProposalHistoryQuery(siteId, offerId),
            cancellationToken));

    private static async Task<Ok<ProposalDetailsDto>> GetProposal(
        IMediator mediator,
        Guid siteId,
        Guid proposalId,
        CancellationToken cancellationToken) =>
        TypedResults.Ok(await mediator.Send(
            new ProposalByIdQuery(siteId, proposalId),
            cancellationToken));

    private static async Task<NoContent> UpdateProposalMetadata(
        IMediator mediator,
        Guid siteId,
        Guid proposalId,
        UpdateProposalMetadataRequest request,
        CancellationToken cancellationToken)
    {
        await mediator.Send(
            new UpdateProposalMetadataCommand(
                siteId,
                proposalId,
                request.ValidUntil,
                request.PublicNotes,
                request.PaymentTerms,
                request.ChangeSummary),
            cancellationToken);
        return TypedResults.NoContent();
    }

    private static async Task<NoContent> IssueProposal(
        IMediator mediator, Guid siteId, Guid proposalId, IssueProposalRequest? request,
        CancellationToken cancellationToken)
    {
        await mediator.Send(new IssueProposalCommand(siteId, proposalId, request?.ReviewVersion, request?.Fields), cancellationToken);
        return TypedResults.NoContent();
    }

    private static async Task<Created<ProposalCreatedResponse>> StartRevision(
        IMediator mediator, Guid siteId, Guid proposalId, StartProposalRevisionRequest request,
        CancellationToken cancellationToken)
    {
        var draftId = await mediator.Send(
            new StartProposalRevisionCommand(siteId, proposalId, request.ChangeRequestId), cancellationToken);
        return TypedResults.Created($"/sites/{siteId}/proposals/{draftId}", new ProposalCreatedResponse(draftId));
    }

    private static async Task<Ok<ProposalRevisionReviewDto>> ReviewRevision(
        IMediator mediator, Guid siteId, Guid proposalId, CancellationToken cancellationToken) =>
        TypedResults.Ok(await mediator.Send(new ProposalRevisionReviewQuery(siteId, proposalId), cancellationToken));

    private static async Task<Ok<ProposalIssueReviewDto>> ReviewIssue(
        IMediator mediator, Guid siteId, Guid proposalId, CancellationToken cancellationToken) =>
        TypedResults.Ok(await mediator.Send(new ProposalIssueReviewQuery(siteId, proposalId), cancellationToken));

    private static async Task<NoContent> LinkChangeRequest(
        IMediator mediator, Guid siteId, Guid proposalId, LinkProposalChangeRequestRequest request,
        CancellationToken cancellationToken)
    {
        await mediator.Send(new LinkProposalChangeRequestCommand(siteId, proposalId, request.ChangeRequestId), cancellationToken);
        return TypedResults.NoContent();
    }

    private static async Task<NoContent> DiscardRevision(
        IMediator mediator, Guid siteId, Guid proposalId, CancellationToken cancellationToken)
    {
        await mediator.Send(new DiscardProposalRevisionCommand(siteId, proposalId), cancellationToken);
        return TypedResults.NoContent();
    }

    private static async Task<NoContent> ClarifyChanges(
        IMediator mediator, Guid siteId, Guid proposalId, Guid requestId, ProposalChangeCommentRequest request,
        CancellationToken cancellationToken)
    {
        await mediator.Send(new ClarifyProposalChangesCommand(siteId, proposalId, requestId, request.Comment), cancellationToken);
        return TypedResults.NoContent();
    }

    private static async Task<Created<ClientProposalDetailsDto>> RequestChanges(
        IMediator mediator, Guid siteId, Guid proposalId, ProposalChangeCommentRequest request,
        CancellationToken cancellationToken)
    {
        var details = await mediator.Send(new RequestProposalChangesCommand(siteId, proposalId, request.Comment), cancellationToken);
        return TypedResults.Created(
            $"/client/sites/{siteId}/proposals/{proposalId}#change-request-{details.OpenChangeRequestId}", details);
    }

    private static async Task<Ok<ClientProposalDetailsDto>> WithdrawChanges(
        IMediator mediator, Guid siteId, Guid proposalId, Guid requestId, CancellationToken cancellationToken) =>
        TypedResults.Ok(await mediator.Send(
            new WithdrawProposalChangesCommand(siteId, proposalId, requestId), cancellationToken));

    private static async Task<Ok<ProposalPdfAccessResponse>> GetProposalPdfAccess(
        IMediator mediator,
        IProposalPdfAccessTicketService ticketService,
        IUser user,
        HttpContext httpContext,
        Guid siteId,
        Guid proposalId,
        CancellationToken cancellationToken)
    {
        var file = await mediator.Send(
            new ProposalPdfInfoQuery(siteId, proposalId),
            cancellationToken);
        var expiresAt = DateTimeOffset.UtcNow.Add(PdfAccessLifetime);
        var ticket = ticketService.Create(
            siteId,
            proposalId,
            user.Id ?? throw new UnauthorizedAccessException(),
            expiresAt);
        var url = QueryHelpers.AddQueryString("/proposals/pdf", "ticket", ticket);
        SetSensitiveResponseHeaders(httpContext.Response);
        return TypedResults.Ok(new ProposalPdfAccessResponse(
            url,
            file.FileName,
            file.ContentType,
            expiresAt));
    }

    private static async Task<Results<FileStreamHttpResult, NotFound>> DownloadProposalPdf(
        IMediator mediator,
        IProposalPdfAccessTicketService ticketService,
        HttpContext httpContext,
        string? ticket,
        CancellationToken cancellationToken)
    {
        SetSensitiveResponseHeaders(httpContext.Response);
        if (!ticketService.TryRead(ticket ?? string.Empty, out var accessTicket)
            || accessTicket is null)
        {
            return TypedResults.NotFound();
        }

        var file = await mediator.Send(
            new ProposalPdfDownloadQuery(
                accessTicket.SiteId,
                accessTicket.ProposalId,
                accessTicket.UserId),
            cancellationToken);
        httpContext.Response.ContentLength = file.ContentLength;
        httpContext.Response.GetTypedHeaders().ContentDisposition =
            new ContentDispositionHeaderValue("attachment")
            {
                FileNameStar = file.FileName
            };
        return TypedResults.File(
            file.Stream,
            file.ContentType);
    }

    private static void SetSensitiveResponseHeaders(HttpResponse response)
    {
        response.Headers.CacheControl = "private, no-store";
        response.Headers["Content-Security-Policy"] = "sandbox";
        response.Headers["Referrer-Policy"] = "no-referrer";
        response.Headers["X-Content-Type-Options"] = "nosniff";
    }

    private static async Task<Ok<IReadOnlyList<ClientProposalSummaryDto>>> GetClientProposals(
        IMediator mediator,
        Guid siteId,
        CancellationToken cancellationToken) =>
        TypedResults.Ok(await mediator.Send(
            new ClientProposalListQuery(siteId),
            cancellationToken));

    private static async Task<Ok<ClientProposalDetailsDto>> GetClientProposal(
        IMediator mediator,
        Guid siteId,
        Guid proposalId,
        CancellationToken cancellationToken) =>
        TypedResults.Ok(await mediator.Send(
            new ClientProposalByIdQuery(siteId, proposalId),
            cancellationToken));

    private static async Task<Ok<ClientProposalDetailsDto>> RespondToClientProposal(
        IMediator mediator,
        Guid siteId,
        Guid proposalId,
        RespondToProposalRequest request,
        CancellationToken cancellationToken) =>
        TypedResults.Ok(await mediator.Send(
            new RespondToProposalCommand(
                siteId,
                proposalId,
                request.Decision,
                request.Comment),
            cancellationToken));

    private static async Task<Ok<ProposalPdfAccessResponse>> GetClientProposalPdfAccess(
        IMediator mediator,
        IClientProposalPdfAccessTicketService ticketService,
        IUser user,
        HttpContext httpContext,
        Guid siteId,
        Guid proposalId,
        CancellationToken cancellationToken)
    {
        var file = await mediator.Send(
            new ClientProposalPdfInfoQuery(siteId, proposalId),
            cancellationToken);
        var userId = user.Id ?? throw new UnauthorizedAccessException();
        var expiresAt = DateTimeOffset.UtcNow.Add(PdfAccessLifetime);
        var ticket = ticketService.Create(siteId, proposalId, userId, expiresAt);
        var url = QueryHelpers.AddQueryString(
            "/client/proposals/pdf",
            "ticket",
            ticket);
        SetSensitiveResponseHeaders(httpContext.Response);
        return TypedResults.Ok(new ProposalPdfAccessResponse(
            url,
            file.FileName,
            file.ContentType,
            expiresAt));
    }

    private static async Task<Results<FileStreamHttpResult, NotFound>> DownloadClientProposalPdf(
        IMediator mediator,
        IClientProposalPdfAccessTicketService ticketService,
        IUser user,
        HttpContext httpContext,
        string? ticket,
        CancellationToken cancellationToken)
    {
        SetSensitiveResponseHeaders(httpContext.Response);
        if (!ticketService.TryRead(ticket ?? string.Empty, out var accessTicket)
            || accessTicket is null
            || !string.Equals(user.Id, accessTicket.UserId, StringComparison.Ordinal))
        {
            return TypedResults.NotFound();
        }

        var file = await mediator.Send(
            new ClientProposalPdfDownloadQuery(
                accessTicket.SiteId,
                accessTicket.ProposalId,
                accessTicket.UserId),
            cancellationToken);
        httpContext.Response.ContentLength = file.ContentLength;
        httpContext.Response.GetTypedHeaders().ContentDisposition =
            new ContentDispositionHeaderValue("attachment")
            {
                FileNameStar = file.FileName
            };
        return TypedResults.File(file.Stream, file.ContentType);
    }

    /// <summary>Confirms the primary client recipient displayed in the initial review.</summary>
    public sealed record CreateProposalRequest(string RecipientVersion, InitialProposalFields? Fields);

    /// <summary>Represents the identifier of a newly created Proposal revision.</summary>
    public sealed record ProposalCreatedResponse(Guid Id);

    /// <summary>Contains editable metadata for a draft Proposal.</summary>
    public sealed record UpdateProposalMetadataRequest(
        DateOnly? ValidUntil,
        string? PublicNotes,
        string? PaymentTerms,
        string? ChangeSummary = null);

    /// <summary>Provides the exact revision review accepted by the administrator.</summary>
    public sealed record IssueProposalRequest(string? ReviewVersion, ProposalIssueFields? Fields = null);

    /// <summary>Selects an optional open customer request when starting a revision.</summary>
    public sealed record StartProposalRevisionRequest(Guid? ChangeRequestId);

    /// <summary>Identifies the open request to handle with an existing draft.</summary>
    public sealed record LinkProposalChangeRequestRequest(Guid ChangeRequestId);

    /// <summary>Contains the original change request or clarification text.</summary>
    public sealed record ProposalChangeCommentRequest(string Comment);

    /// <summary>Provides short-lived access to an issued Proposal PDF.</summary>
    public sealed record ProposalPdfAccessResponse(
        string Url,
        string FileName,
        string ContentType,
        DateTimeOffset ExpiresAt);

    /// <summary>Contains an irreversible client Proposal response.</summary>
    public sealed record RespondToProposalRequest(
        string Decision,
        string? Comment);
}
