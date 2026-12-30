using Api.SeedWork;
using Api.SeedWork.Extensions;
using Api.Services;
using Application.Invoices.Commands;
using Application.Invoices.Queries;
using Application.SeedWork.Interfaces;
using Application.SeedWork.Models;
using Application.SeedWork.Security;
using FluentValidation;
using FluentValidation.Results;
using MediatR;
using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.WebUtilities;
using Microsoft.Net.Http.Headers;

namespace Api.Endpoints;

public class Invoices : EndpointGroupBase
{
    private static readonly TimeSpan FileAccessLifetime = TimeSpan.FromMinutes(5);

    public override void Map(WebApplication app)
    {
        var group = app
            .MapGroupCustom(customGroupName: "invoices")
            .RequireAuthorization(AuthorizationPolicies.Administrator);
        var siteGroup = app
            .MapGroupCustom(customGroupName: "invoices")
            .RequireAuthorization(AuthorizationPolicies.AdministratorOrWorker);
        var dashboardGroup = app
            .MapGroupCustom(customGroupName: "dashboard")
            .RequireAuthorization(AuthorizationPolicies.Administrator);
        var fileAccessGroup = app.MapGroupCustom(customGroupName: "invoices");
        var drafts = group.MapGroup("/drafts");

        drafts.MapPost("", CreateDraft)
            .DisableAntiforgery()
            .WithMetadata(new InvoiceIntakeUploadMetadata())
            .WithName("CreateInvoiceDraft")
            .WithSummary("Create an invoice draft from one PDF")
            .ProducesValidationProblem()
            .Produces(StatusCodes.Status401Unauthorized)
            .Produces(StatusCodes.Status403Forbidden)
            .Produces(StatusCodes.Status409Conflict)
            .Produces(StatusCodes.Status413PayloadTooLarge);
        drafts.MapPost("/photos", CreateDraftFromPhotos)
            .DisableAntiforgery()
            .WithMetadata(new InvoiceIntakeUploadMetadata())
            .WithName("CreateInvoiceDraftFromPhotos")
            .WithSummary("Create one invoice draft from an ordered set of photos")
            .ProducesValidationProblem()
            .Produces(StatusCodes.Status401Unauthorized)
            .Produces(StatusCodes.Status403Forbidden)
            .Produces(StatusCodes.Status409Conflict)
            .Produces(StatusCodes.Status413PayloadTooLarge);
        drafts.MapPost("/photos/preview", PreviewPhoto)
            .DisableAntiforgery()
            .WithMetadata(new InvoiceIntakeUploadMetadata())
            .WithName("PreviewInvoicePhoto")
            .WithSummary("Preview an invoice photo as a JPEG")
            .Produces(StatusCodes.Status200OK, contentType: "image/jpeg")
            .ProducesValidationProblem()
            .Produces(StatusCodes.Status401Unauthorized)
            .Produces(StatusCodes.Status403Forbidden)
            .Produces(StatusCodes.Status413PayloadTooLarge);
        drafts.MapGet("", ListDrafts)
            .WithName("ListInvoiceDrafts")
            .WithSummary("List invoice drafts awaiting review")
            .Produces(StatusCodes.Status401Unauthorized)
            .Produces(StatusCodes.Status403Forbidden)
            .ProducesValidationProblem();
        drafts.MapGet("/{invoiceId:guid}", GetDraft)
            .WithName("GetInvoiceDraft")
            .WithSummary("Get an invoice draft and its PDF address")
            .Produces(StatusCodes.Status401Unauthorized)
            .Produces(StatusCodes.Status403Forbidden)
            .Produces(StatusCodes.Status404NotFound);
        drafts.MapPatch("/{invoiceId:guid}/approve", ApproveDraft)
            .WithName("ApproveInvoiceDraft")
            .WithSummary("Approve an invoice draft with its confirmed values")
            .WithDescription("An identical approval can be retried. Different values for an approved invoice conflict.")
            .Produces<ApproveInvoiceDraftResponse>(StatusCodes.Status200OK)
            .Produces(StatusCodes.Status400BadRequest)
            .Produces(StatusCodes.Status401Unauthorized)
            .Produces(StatusCodes.Status403Forbidden)
            .Produces(StatusCodes.Status404NotFound)
            .ProducesProblem(StatusCodes.Status409Conflict);
        drafts.MapPost("/{invoiceId:guid}/extraction/retry", RetryDraftExtraction)
            .WithName("RetryInvoiceDraftExtraction")
            .WithSummary("Queue another extraction attempt for a failed invoice draft")
            .Produces(StatusCodes.Status202Accepted)
            .Produces(StatusCodes.Status401Unauthorized)
            .Produces(StatusCodes.Status403Forbidden)
            .Produces(StatusCodes.Status404NotFound)
            .ProducesProblem(StatusCodes.Status409Conflict);
        drafts.MapGet("/{invoiceId:guid}/file", DownloadDraftFile)
            .WithName("DownloadInvoiceDraftFile")
            .WithSummary("Open the original invoice draft PDF")
            .Produces(StatusCodes.Status200OK, contentType: "application/pdf")
            .Produces(StatusCodes.Status401Unauthorized)
            .Produces(StatusCodes.Status403Forbidden)
            .Produces(StatusCodes.Status404NotFound);

        group.MapPost(string.Empty, CreateInvoice);
        group.MapGet("/{invoiceId:guid}/products", GetDashboardInvoiceProducts)
            .WithName("GetDashboardInvoiceProducts")
            .WithSummary("Get saved invoice product lines in document order")
            .Produces<IReadOnlyList<DashboardInvoiceProduct>>()
            .Produces(StatusCodes.Status401Unauthorized)
            .Produces(StatusCodes.Status403Forbidden)
            .Produces(StatusCodes.Status404NotFound);
        group.MapGet("/{invoiceId:guid}/file", DownloadDashboardInvoiceDocument)
            .WithName("DownloadDashboardInvoiceDocument")
            .WithSummary("Download the stored invoice document")
            .Produces<FileStreamHttpResult>(StatusCodes.Status200OK, "application/pdf", "image/jpeg", "image/png")
            .Produces(StatusCodes.Status401Unauthorized)
            .Produces(StatusCodes.Status403Forbidden)
            .Produces(StatusCodes.Status404NotFound);
        group.MapPut("/{invoiceId:guid}", UpdateInvoice);
        group.MapPut("/{invoiceId:guid}/site-allocations", UpdateInvoiceSiteAllocations);
        group.MapPut("/{invoiceId:guid}/file", UploadInvoiceFile)
            .DisableAntiforgery()
            .WithName("UploadInvoiceFile")
            .WithSummary("Upload or replace an invoice file")
            .Produces(StatusCodes.Status204NoContent)
            .ProducesValidationProblem()
            .Produces(StatusCodes.Status413PayloadTooLarge)
            .Produces(StatusCodes.Status404NotFound);
        siteGroup.MapPost("/site/{siteId:guid}/file", CreateInvoiceFromFile)
            .DisableAntiforgery()
            .WithMetadata(new InvoiceIntakeUploadMetadata())
            .WithName("CreateInvoiceFromFile")
            .WithSummary("Create a site invoice draft from an uploaded PDF or photo")
            .Produces<CreateInvoiceFromFileResponse>(StatusCodes.Status201Created)
            .ProducesValidationProblem()
            .Produces(StatusCodes.Status404NotFound)
            .Produces(StatusCodes.Status413PayloadTooLarge);
        siteGroup.MapGet("/site/{siteId:guid}", GetSiteInvoices)
            .WithName("GetSiteInvoices")
            .WithSummary("Get invoices allocated to an assigned site")
            .Produces<IReadOnlyList<SiteInvoiceDto>>(StatusCodes.Status200OK)
            .Produces(StatusCodes.Status404NotFound);
        siteGroup.MapGet(
                "/site/{siteId:guid}/{invoiceId:guid}/file-access",
                GetInvoiceFileAccess)
            .WithName("GetInvoiceFileAccess")
            .WithSummary("Get temporary read access to an invoice file")
            .Produces<InvoiceFileAccessDto>(StatusCodes.Status200OK)
            .Produces(StatusCodes.Status404NotFound);
        fileAccessGroup.MapGet("/file", DownloadInvoiceFile)
            .AllowAnonymous()
            .WithName("DownloadInvoiceFile")
            .WithSummary("Open an invoice file using temporary access")
            .Produces(StatusCodes.Status200OK)
            .Produces(StatusCodes.Status404NotFound);
        dashboardGroup.MapGet("/invoices", GetDashboardInvoices);
    }

    [RequestSizeLimit(InvoiceFileValidation.MaxRequestSize)]
    [RequestFormLimits(MultipartBodyLengthLimit = InvoiceFileValidation.MaxRequestSize)]
    private static async Task<Created<CreateInvoiceDraftResponse>> CreateDraft(
        IMediator mediator,
        HttpRequest request,
        [FromForm] IFormFile file,
        CancellationToken cancellationToken)
    {
        if (request.Form.Files.Count != 1)
        {
            throw new ValidationException([new ValidationFailure("file", "Supply exactly one PDF document.")]);
        }

        await using var stream = file.OpenReadStream();
        var uploadedFile = new UploadedInvoiceFile(stream, file.FileName, file.ContentType, file.Length);
        var key = GetSubmissionKey(request, required: false);
        var id = await mediator.Send(new CreateInvoiceDraftCommand(uploadedFile, key), cancellationToken);
        return TypedResults.Created($"/invoices/drafts/{id}", new CreateInvoiceDraftResponse(id));
    }

    [RequestSizeLimit(InvoiceFileValidation.MaxRequestSize)]
    [RequestFormLimits(MultipartBodyLengthLimit = InvoiceFileValidation.MaxRequestSize)]
    private static async Task<Created<CreateInvoiceDraftResponse>> CreateDraftFromPhotos(
        IMediator mediator, HttpRequest request, IFormFileCollection files, CancellationToken cancellationToken)
    {
        if (files.Count is < 1 or > InvoiceFileValidation.MaxPhotos || files.Any(file => file.Name != "photos"))
        {
            throw new ValidationException(
                [new ValidationFailure("photos", "Supply between 1 and 20 files in the photos field.")]);
        }

        var key = GetSubmissionKey(request, required: true)!.Value;
        var photos = new List<UploadedInvoiceFile>(files.Count);
        try
        {
            foreach (var file in files)
            {
                photos.Add(new UploadedInvoiceFile(file.OpenReadStream(), file.FileName, file.ContentType, file.Length));
            }

            var id = await mediator.Send(new CreateInvoiceDraftFromPhotosCommand(photos, key), cancellationToken);
            return TypedResults.Created($"/invoices/drafts/{id}", new CreateInvoiceDraftResponse(id));
        }
        finally
        {
            foreach (var photo in photos)
            {
                await photo.DisposeAsync();
            }
        }
    }

    [RequestSizeLimit(InvoiceFileValidation.MaxRequestSize)]
    [RequestFormLimits(MultipartBodyLengthLimit = InvoiceFileValidation.MaxRequestSize)]
    private static async Task<FileContentHttpResult> PreviewPhoto(
        IMediator mediator, HttpRequest request, HttpResponse response, [FromForm] IFormFile file,
        CancellationToken cancellationToken)
    {
        if (request.Form.Files.Count != 1)
        {
            throw new ValidationException([new ValidationFailure("file", "Supply exactly one photo.")]);
        }

        await using var photo = new UploadedInvoiceFile(file.OpenReadStream(), file.FileName, file.ContentType, file.Length);
        var jpeg = await mediator.Send(new PreviewInvoicePhotoCommand(photo), cancellationToken);
        SetSensitiveResponseHeaders(response);
        return TypedResults.File(jpeg, "image/jpeg");
    }

    private static Guid? GetSubmissionKey(HttpRequest request, bool required)
    {
        if (!request.Headers.TryGetValue("Idempotency-Key", out var value) && !required)
        {
            return null;
        }

        if (value.Count != 1 || !Guid.TryParse(value[0], out var key) || key == Guid.Empty)
        {
            throw new ValidationException(
                [new ValidationFailure("Idempotency-Key", "Supply a valid submission key.")]);
        }

        return key;
    }

    private static async Task<Ok<PagedResult<InvoiceDraftSummary>>> ListDrafts(
        IMediator mediator, HttpResponse response, CancellationToken cancellationToken,
        int pageIndex = 0, int pageSize = 50)
    {
        var result = await mediator.Send(new ListInvoiceDraftsQuery(pageIndex, pageSize), cancellationToken);
        SetSensitiveResponseHeaders(response);
        return TypedResults.Ok(result);
    }

    private static async Task<Ok<InvoiceDraftDetails>> GetDraft(
        IMediator mediator, HttpResponse response, Guid invoiceId, CancellationToken cancellationToken)
    {
        var draft = await mediator.Send(new GetInvoiceDraftQuery(invoiceId), cancellationToken);
        SetSensitiveResponseHeaders(response);
        return TypedResults.Ok(draft with { FileUrl = $"/invoices/drafts/{invoiceId}/file" });
    }

    private static async Task<Results<Accepted, NotFound, ProblemHttpResult>> RetryDraftExtraction(
        IMediator mediator, Guid invoiceId, CancellationToken cancellationToken)
    {
        var result = await mediator.Send(new RetryInvoiceDraftExtractionCommand(invoiceId), cancellationToken);
        return result switch
        {
            InvoiceDraftExtractionRetryResult.Accepted => TypedResults.Accepted($"/invoices/drafts/{invoiceId}"),
            InvoiceDraftExtractionRetryResult.NotFound => TypedResults.NotFound(),
            _ => TypedResults.Problem(statusCode: StatusCodes.Status409Conflict,
                title: "Extraction retry is unavailable for this invoice draft.")
        };
    }

    private static async Task<Results<Ok<ApproveInvoiceDraftResponse>, NotFound, ProblemHttpResult>> ApproveDraft(
        IMediator mediator, Guid invoiceId, ApproveInvoiceDraftRequest request, CancellationToken cancellationToken)
    {
        var result = await mediator.Send(new ApproveInvoiceDraftCommand(invoiceId, request), cancellationToken);
        return result switch
        {
            InvoiceDraftApprovalResult.Approved => TypedResults.Ok(new ApproveInvoiceDraftResponse(invoiceId)),
            InvoiceDraftApprovalResult.NotFound => TypedResults.NotFound(),
            _ => TypedResults.Problem(statusCode: StatusCodes.Status409Conflict,
                title: "This invoice has already been approved with different values or is no longer awaiting review.")
        };
    }

    private static async Task<FileStreamHttpResult> DownloadDraftFile(
        IMediator mediator, HttpResponse response, Guid invoiceId, CancellationToken cancellationToken)
    {
        var file = await mediator.Send(new DownloadInvoiceDraftFileQuery(invoiceId), cancellationToken);
        SetSensitiveResponseHeaders(response);
        response.ContentLength = file.ContentLength;
        response.GetTypedHeaders().ContentDisposition = new ContentDispositionHeaderValue("inline")
        {
            FileNameStar = file.FileName
        };
        return TypedResults.File(file.Stream, file.ContentType);
    }

    private static async Task<IResult> CreateInvoice(
        IMediator mediator,
        CreateInvoiceCommand command,
        CancellationToken cancellationToken)
    {
        var invoiceId = await mediator.Send(command, cancellationToken);
        return TypedResults.Created($"/invoices/{invoiceId}", new { id = invoiceId });
    }

    private static async Task<Ok<IReadOnlyList<DashboardInvoiceProduct>>> GetDashboardInvoiceProducts(
        IMediator mediator, HttpResponse response, Guid invoiceId, CancellationToken cancellationToken)
    {
        SetSensitiveResponseHeaders(response);
        var products = await mediator.Send(new GetDashboardInvoiceProductsQuery(invoiceId), cancellationToken);
        return TypedResults.Ok(products);
    }

    private static async Task<FileStreamHttpResult> DownloadDashboardInvoiceDocument(
        IMediator mediator, HttpResponse response, Guid invoiceId, CancellationToken cancellationToken)
    {
        SetSensitiveResponseHeaders(response);
        var file = await mediator.Send(new DownloadDashboardInvoiceDocumentQuery(invoiceId), cancellationToken);
        response.ContentLength = file.ContentLength;
        return TypedResults.File(file.Stream, file.ContentType, file.FileName);
    }

    private static async Task<NoContent> UpdateInvoiceSiteAllocations(
        IMediator mediator,
        Guid invoiceId,
        UpdateInvoiceSiteAllocationsCommand command,
        CancellationToken cancellationToken)
    {
        command.InvoiceId = invoiceId;
        await mediator.Send(command, cancellationToken);
        return TypedResults.NoContent();
    }

    private static async Task<NoContent> UpdateInvoice(
        IMediator mediator,
        Guid invoiceId,
        UpdateInvoiceCommand command,
        CancellationToken cancellationToken)
    {
        command.InvoiceId = invoiceId;
        await mediator.Send(command, cancellationToken);
        return TypedResults.NoContent();
    }

    [RequestSizeLimit(InvoiceFileValidation.MaxRequestSize)]
    [RequestFormLimits(MultipartBodyLengthLimit = InvoiceFileValidation.MaxRequestSize)]
    private static async Task<NoContent> UploadInvoiceFile(
        IMediator mediator,
        Guid invoiceId,
        [FromForm] IFormFile file,
        CancellationToken cancellationToken)
    {
        await using var stream = file.OpenReadStream();
        var uploadedFile = new UploadedInvoiceFile(
            stream,
            Path.GetFileName(file.FileName),
            file.ContentType,
            file.Length);

        await mediator.Send(
            new UploadInvoiceFileCommand(invoiceId, uploadedFile),
            cancellationToken);
        return TypedResults.NoContent();
    }

    [RequestSizeLimit(InvoiceFileValidation.MaxRequestSize)]
    [RequestFormLimits(MultipartBodyLengthLimit = InvoiceFileValidation.MaxRequestSize)]
    private static async Task<Created<CreateInvoiceFromFileResponse>> CreateInvoiceFromFile(
        IMediator mediator,
        HttpRequest request,
        Guid siteId,
        [FromForm] IFormFile file,
        CancellationToken cancellationToken)
    {
        if (request.Form.Files.Count != 1)
        {
            throw new ValidationException([new ValidationFailure("file", "Supply exactly one invoice file.")]);
        }

        await using var stream = file.OpenReadStream();
        var uploadedFile = new UploadedInvoiceFile(
            stream,
            Path.GetFileName(file.FileName),
            file.ContentType,
            file.Length);
        var invoiceId = await mediator.Send(
            new CreateInvoiceFromFileCommand(siteId, uploadedFile),
            cancellationToken);

        return TypedResults.Created(
            $"/invoices/{invoiceId}",
            new CreateInvoiceFromFileResponse(invoiceId));
    }

    private static async Task<Ok<IReadOnlyList<SiteInvoiceDto>>> GetSiteInvoices(
        IMediator mediator,
        Guid siteId,
        CancellationToken cancellationToken)
    {
        var invoices = await mediator.Send(
            new SiteInvoicesQuery(siteId),
            cancellationToken);
        return TypedResults.Ok(invoices);
    }

    private static async Task<Ok<InvoiceFileAccessDto>> GetInvoiceFileAccess(
        IMediator mediator,
        IInvoiceFileAccessTicketService ticketService,
        IUser user,
        HttpContext httpContext,
        Guid siteId,
        Guid invoiceId,
        CancellationToken cancellationToken)
    {
        var fileInfo = await mediator.Send(
            new InvoiceFileAccessQuery(siteId, invoiceId),
            cancellationToken);
        var expiresAt = DateTimeOffset.UtcNow.Add(FileAccessLifetime);
        var ticket = ticketService.Create(
            siteId,
            invoiceId,
            user.Id ?? throw new UnauthorizedAccessException(),
            expiresAt);
        var relativeUrl = QueryHelpers.AddQueryString(
            "/invoices/file",
            "ticket",
            ticket);

        SetSensitiveResponseHeaders(httpContext.Response);

        return TypedResults.Ok(new InvoiceFileAccessDto(
            relativeUrl,
            fileInfo.FileName,
            fileInfo.ContentType,
            expiresAt));
    }

    private static async Task<Results<FileStreamHttpResult, NotFound>> DownloadInvoiceFile(
        IMediator mediator,
        IInvoiceFileAccessTicketService ticketService,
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
            new InvoiceFileDownloadQuery(
                accessTicket.SiteId,
                accessTicket.InvoiceId,
                accessTicket.UserId),
            cancellationToken);

        httpContext.Response.ContentLength = file.ContentLength;
        httpContext.Response.GetTypedHeaders().ContentDisposition =
            new ContentDispositionHeaderValue("inline")
            {
                FileNameStar = file.FileName
            };

        return TypedResults.File(file.Stream, file.ContentType);
    }

    private static void SetSensitiveResponseHeaders(HttpResponse response)
    {
        response.Headers.CacheControl = "private, no-store";
        response.Headers["Content-Security-Policy"] = "sandbox";
        response.Headers["Referrer-Policy"] = "no-referrer";
        response.Headers["X-Content-Type-Options"] = "nosniff";
    }

    private static async Task<Ok<PagedResult<DashboardInvoiceDto>>> GetDashboardInvoices(
        IMediator mediator,
        [AsParameters] DashboardInvoicesQuery query
    )
    {
        var invoices = await mediator.Send(query);
        return TypedResults.Ok(invoices);
    }

    public sealed record CreateInvoiceFromFileResponse(Guid Id);

    internal sealed class InvoiceIntakeUploadMetadata;

    /// <summary>Identifies the newly created invoice draft.</summary>
    public sealed record CreateInvoiceDraftResponse(Guid Id);

    /// <summary>Identifies the existing invoice record after approval.</summary>
    public sealed record ApproveInvoiceDraftResponse(Guid Id);
}
