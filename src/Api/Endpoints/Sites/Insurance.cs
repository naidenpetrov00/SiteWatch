using Api.SeedWork;
using Application.Insurance;
using Application.SeedWork.Models;
using FluentValidation;
using FluentValidation.Results;
using MediatR;
using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.AspNetCore.Mvc;

namespace Api.Endpoints.Sites;

public sealed class Insurance : EndpointGroupBase
{
    internal sealed class EndpointMetadata
    {
    }

    private sealed class DocumentUploadMetadata
    {
    }

    internal static async Task AuthorizeDocumentUploadAsync(HttpContext context, RequestDelegate next)
    {
        if (context.GetEndpoint()?.Metadata.GetMetadata<DocumentUploadMetadata>() is not null)
        {
            // Authorization middleware has authenticated the caller. Form binding runs in the endpoint delegate.
            var siteId = Guid.Parse((string)context.Request.RouteValues["siteId"]!);
            var policyId = Guid.Parse((string)context.Request.RouteValues["policyId"]!);
            var sender = context.RequestServices.GetRequiredService<ISender>();
            await sender.Send(new CheckInsuranceDocumentUploadQuery(siteId, policyId), context.RequestAborted);
        }

        await next(context);
    }

    public override void Map(WebApplication app)
    {
        var metadata = new EndpointMetadata();
        var site = app.MapGroup("/sites/{siteId:guid}/insurance")
            .RequireAuthorization().WithTags("Insurance").WithMetadata(metadata);
        var client = app.MapGroup("/client/sites/{siteId:guid}/insurance/requests")
            .RequireAuthorization().WithTags("Insurance").WithMetadata(metadata);
        var dashboard = app.MapGroup("/dashboard/insurance")
            .RequireAuthorization().WithTags("Insurance").WithMetadata(metadata);

        site.MapGet("/policies", (ISender sender, Guid siteId, string? view, CancellationToken ct) =>
                OkAsync(sender, new ListInsurancePoliciesQuery(siteId, view), ct))
            .WithName("ListSiteInsurancePolicies")
            .WithSummary("List insurance policies for a site")
            .WithDescription("The view is all (default), current, upcoming, or history.")
            .Produces(StatusCodes.Status400BadRequest)
            .Produces(StatusCodes.Status404NotFound);
        site.MapGet("/policies/{policyId:guid}", (ISender sender, Guid siteId, Guid policyId, CancellationToken ct) =>
                OkAsync(sender, new GetInsurancePolicyQuery(siteId, policyId), ct))
            .WithName("GetSiteInsurancePolicy")
            .WithSummary("Get an insurance policy")
            .Produces(StatusCodes.Status404NotFound);
        site.MapPost("/policies", RegisterPolicy)
            .WithName("RegisterSiteInsurancePolicy")
            .WithSummary("Register an issued insurance policy")
            .Produces(StatusCodes.Status400BadRequest)
            .Produces(StatusCodes.Status403Forbidden)
            .Produces(StatusCodes.Status404NotFound)
            .ProducesProblem(StatusCodes.Status409Conflict);
        site.MapPut("/policies/{policyId:guid}", (
                ISender sender, Guid siteId, Guid policyId, InsurancePolicyInput input, CancellationToken ct) =>
                OkAsync(sender, new UpdateInsurancePolicyCommand(siteId, policyId, input), ct))
            .WithName("UpdateSiteInsurancePolicy")
            .WithSummary("Correct the details of a registered insurance policy")
            .Produces(StatusCodes.Status400BadRequest)
            .Produces(StatusCodes.Status403Forbidden)
            .Produces(StatusCodes.Status404NotFound)
            .ProducesProblem(StatusCodes.Status409Conflict);
        site.MapPost("/policies/{policyId:guid}/void", (
                ISender sender, Guid siteId, Guid policyId, CancellationToken ct) =>
                OkAsync(sender, new VoidInsurancePolicyCommand(siteId, policyId), ct))
            .WithName("VoidSiteInsurancePolicy")
            .WithSummary("Void an insurance policy in the register")
            .Produces(StatusCodes.Status403Forbidden)
            .Produces(StatusCodes.Status404NotFound)
            .ProducesProblem(StatusCodes.Status409Conflict);
        site.MapGet("/policies/{policyId:guid}/document", DownloadDocument)
            .WithName("DownloadSiteInsuranceDocument")
            .WithSummary("Download the original PDF for an insurance policy")
            .Produces(StatusCodes.Status200OK, contentType: InsuranceDocumentLimits.ContentType)
            .Produces(StatusCodes.Status404NotFound)
            .ProducesProblem(StatusCodes.Status502BadGateway);
        site.MapPut("/policies/{policyId:guid}/document", UploadDocument)
            .WithMetadata(new DocumentUploadMetadata())
            .DisableAntiforgery()
            .WithName("UploadSiteInsuranceDocument")
            .WithSummary("Add or replace the original insurance policy PDF")
            .WithDescription("Send one multipart file named file. The maximum PDF size is 100 MiB.")
            .Produces(StatusCodes.Status400BadRequest)
            .Produces(StatusCodes.Status403Forbidden)
            .Produces(StatusCodes.Status404NotFound)
            .ProducesProblem(StatusCodes.Status409Conflict)
            .Produces(StatusCodes.Status413PayloadTooLarge)
            .Produces(StatusCodes.Status415UnsupportedMediaType)
            .ProducesProblem(StatusCodes.Status502BadGateway);

        client.MapGet("", (ISender sender, Guid siteId, CancellationToken ct) =>
                OkAsync(sender, new ListClientInsuranceRequestsQuery(siteId), ct))
            .WithName("ListClientSiteInsuranceRequests")
            .WithSummary("List the primary client's own insurance requests for a site")
            .Produces(StatusCodes.Status404NotFound);
        client.MapGet("/{requestId:guid}", (ISender sender, Guid siteId, Guid requestId, CancellationToken ct) =>
                OkAsync(sender, new GetClientInsuranceRequestQuery(siteId, requestId), ct))
            .WithName("GetClientSiteInsuranceRequest")
            .WithSummary("Get one of the primary client's own insurance requests")
            .Produces(StatusCodes.Status404NotFound);
        client.MapPost("", SubmitRequest)
            .WithName("SubmitClientSiteInsuranceRequest")
            .WithSummary("Submit a new insurance or renewal request")
            .Produces(StatusCodes.Status400BadRequest)
            .Produces(StatusCodes.Status404NotFound)
            .ProducesProblem(StatusCodes.Status409Conflict);

        site.MapGet("/requests/{requestId:guid}", (ISender sender, Guid siteId, Guid requestId, CancellationToken ct) =>
                OkAsync(sender, new GetDashboardInsuranceRequestQuery(siteId, requestId), ct))
            .WithName("GetDashboardSiteInsuranceRequest")
            .WithSummary("Get insurance request details for the team")
            .Produces(StatusCodes.Status403Forbidden)
            .Produces(StatusCodes.Status404NotFound);
        site.MapPatch("/requests/{requestId:guid}/status", (
                ISender sender, Guid siteId, Guid requestId, ChangeInsuranceRequestStatusInput input, CancellationToken ct) =>
                OkAsync(sender, new ChangeInsuranceRequestStatusCommand(siteId, requestId, input), ct))
            .WithName("ChangeSiteInsuranceRequestStatus")
            .WithSummary("Take or close an insurance request")
            .WithDescription("PolicyIssued requires exactly one of policyId or policy.")
            .Produces(StatusCodes.Status400BadRequest)
            .Produces(StatusCodes.Status403Forbidden)
            .Produces(StatusCodes.Status404NotFound)
            .ProducesProblem(StatusCodes.Status409Conflict);

        dashboard.MapGet("/sites", (ISender sender, CancellationToken ct) =>
                OkAsync(sender, new ListDashboardInsuranceSitesQuery(), ct))
            .WithName("ListDashboardInsuranceSites")
            .WithSummary("List sites where the current user can manage insurance")
            .Produces(StatusCodes.Status401Unauthorized)
            .Produces(StatusCodes.Status403Forbidden);
        dashboard.MapGet("/requests", ListDashboardRequests)
            .WithName("ListDashboardInsuranceRequests")
            .WithSummary("List the dashboard insurance request queue")
            .WithDescription("Open requests are shown by default. Supply a request status or all to override that filter.")
            .Produces(StatusCodes.Status400BadRequest)
            .Produces(StatusCodes.Status403Forbidden);
        dashboard.MapGet("/policies/expiring", ListExpiringPolicies)
            .WithName("ListDashboardExpiringInsurancePolicies")
            .WithSummary("List non-voided policies expiring through the next 30 days")
            .Produces(StatusCodes.Status400BadRequest)
            .Produces(StatusCodes.Status403Forbidden);
    }

    private static Task<Ok<PagedResult<DashboardInsuranceRequestResponse>>> ListDashboardRequests(
        ISender sender, Guid? siteId, string? status, CancellationToken cancellationToken,
        int pageIndex = 0, int pageSize = 50) =>
        OkAsync(sender, new ListDashboardInsuranceRequestsQuery(pageIndex, pageSize, siteId, status), cancellationToken);

    private static Task<Ok<PagedResult<ExpiringInsurancePolicyResponse>>> ListExpiringPolicies(
        ISender sender, CancellationToken cancellationToken, int pageIndex = 0, int pageSize = 50) =>
        OkAsync(sender, new ListExpiringInsurancePoliciesQuery(pageIndex, pageSize), cancellationToken);

    private static async Task<Created<InsurancePolicyResponse>> RegisterPolicy(
        ISender sender, Guid siteId, InsurancePolicyInput input, CancellationToken cancellationToken)
    {
        var response = await sender.Send(new RegisterInsurancePolicyCommand(siteId, input), cancellationToken);
        return TypedResults.Created($"/sites/{siteId}/insurance/policies/{response.Id}", response);
    }

    private static async Task<Created<InsuranceRequestResponse>> SubmitRequest(
        ISender sender, Guid siteId, SubmitInsuranceRequestInput input, CancellationToken cancellationToken)
    {
        var response = await sender.Send(new SubmitInsuranceRequestCommand(siteId, input), cancellationToken);
        return TypedResults.Created($"/client/sites/{siteId}/insurance/requests/{response.Id}", response);
    }

    [RequestSizeLimit(InsuranceDocumentLimits.MaxRequestSize)]
    [RequestFormLimits(MultipartBodyLengthLimit = InsuranceDocumentLimits.MaxRequestSize)]
    private static async Task<Ok<InsurancePolicyResponse>> UploadDocument(
        ISender sender,
        HttpRequest request,
        Guid siteId,
        Guid policyId,
        [FromForm] IFormFile file,
        CancellationToken cancellationToken)
    {
        if (file.Length > InsuranceDocumentLimits.MaxFileSize)
        {
            throw new BadHttpRequestException("The PDF exceeds 100 MiB.", StatusCodes.Status413PayloadTooLarge);
        }

        if (request.Form.Files.Count != 1)
        {
            throw new ValidationException([new ValidationFailure("file", "Supply exactly one PDF document.")]);
        }

        await using var stream = file.OpenReadStream();
        return await OkAsync(
            sender,
            new UploadInsuranceDocumentCommand(siteId, policyId, stream, file.Length, file.ContentType, file.FileName),
            cancellationToken);
    }

    private static async Task<FileStreamHttpResult> DownloadDocument(
        ISender sender, HttpResponse response, Guid siteId, Guid policyId, CancellationToken cancellationToken)
    {
        var document = await sender.Send(new DownloadInsuranceDocumentQuery(siteId, policyId), cancellationToken);
        response.Headers.CacheControl = "private, no-store";
        response.Headers["X-Content-Type-Options"] = "nosniff";
        return TypedResults.File(document.Content, InsuranceDocumentLimits.ContentType, document.FileName);
    }

    private static async Task<Ok<T>> OkAsync<T>(
        ISender sender, IRequest<T> request, CancellationToken cancellationToken) =>
        TypedResults.Ok(await sender.Send(request, cancellationToken));
}
