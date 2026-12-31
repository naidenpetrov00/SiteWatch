using System.Text.Json;
using Application.ActivityCatalog;
using Application.ProductCatalog;
using Application.TerritorialStructure;
using Application.Cameras;
using Application.Cameras.Streaming;
using Application.Persons;
using Application.RetailerListings;
using Application.Retailers;
using Application.RetailerExtractionProfiles;
using Application.RetailerPriceCollections;
using Application.Offers;
using Application.Proposals;
using Application.Assets;
using Application.Insurance;
using Application.Invoices.Commands;
using Application.WorkPlans;
using Ardalis.GuardClauses;
using Application.SeedWork.Exceptions;
using FluentValidation;

namespace Api.SeedWork.Exceptions;

internal sealed class ExceptionMiddleware(
    RequestDelegate next,
    ILogger<ExceptionMiddleware> logger)
{
    public async Task InvokeAsync(HttpContext context)
    {
        try
        {
            await next(context);
        }
        catch (BadHttpRequestException ex)
            when (context.GetEndpoint()?.Metadata.GetMetadata<Api.Endpoints.Sites.Insurance.EndpointMetadata>() is not null)
        {
            var status = ex.InnerException is BadHttpRequestException inner ? inner.StatusCode : ex.StatusCode;
            context.Response.StatusCode = status;
            context.Response.ContentType = "application/problem+json";
            await context.Response.WriteAsync(JsonSerializer.Serialize(new
            {
                status,
                title = status == StatusCodes.Status413PayloadTooLarge ? "The PDF exceeds 100 MiB." : "Invalid request.",
                instance = context.Request.Path.Value,
            }));
        }
        catch (BadHttpRequestException ex)
            when (context.GetEndpoint()?.Metadata.GetMetadata<Api.Endpoints.Offers.ManualItemRequestMetadata>() is not null)
        {
            await Results.Problem(
                statusCode: ex.StatusCode,
                title: "Invalid manual item request",
                detail: "Supply a valid manual item with a quantity and a unit price in EUR.",
                instance: context.Request.Path.Value).ExecuteAsync(context);
        }
        catch (BadHttpRequestException ex)
            when (context.GetEndpoint()?.Metadata.GetMetadata<Api.Endpoints.Supplements.ValidationMetadata>() is not null)
        {
            await Results.Problem(
                statusCode: ex.StatusCode,
                title: "Invalid supplement request",
                instance: context.Request.Path.Value).ExecuteAsync(context);
        }
        catch (BadHttpRequestException ex)
            when (context.GetEndpoint()?.Metadata.GetMetadata<Api.Endpoints.Invoices.InvoiceIntakeUploadMetadata>() is not null)
        {
            var status = ex.InnerException is BadHttpRequestException inner ? inner.StatusCode : ex.StatusCode;
            await Results.Problem(
                statusCode: status,
                title: status == StatusCodes.Status413PayloadTooLarge
                    ? "The invoice upload exceeds 20 MB."
                    : "Invalid invoice upload.",
                instance: context.Request.Path.Value).ExecuteAsync(context);
        }
        catch (ValidationException ex)
            when (context.GetEndpoint()?.Metadata.GetMetadata<Api.Endpoints.Supplements.ValidationMetadata>() is not null)
        {
            var errors = ex.Errors.GroupBy(error => error.PropertyName)
                .ToDictionary(group => group.Key, group => group.Select(error => error.ErrorMessage).ToArray());
            await Results.ValidationProblem(errors,
                detail: string.Join(" ", ex.Errors.Select(error => error.ErrorMessage)))
                .ExecuteAsync(context);
        }
        catch (ValidationException ex)
        {
            context.Response.StatusCode = StatusCodes.Status400BadRequest;
            context.Response.Headers.ContentType = "application/json";

            var errors = ex.Errors.Select(e => new
            {
                field = e.PropertyName,
                message = e.ErrorMessage,
                code = e.ErrorCode
            });

            await context.Response.WriteAsync(JsonSerializer.Serialize(new
            {
                error = "validation_error",
                details = errors
            }));
        }
        catch (NotFoundException ex)
        {
            context.Response.StatusCode = StatusCodes.Status404NotFound;
            context.Response.ContentType = "application/json";
            var payload = new
            {
                title = "Resource not found",
                detail = ex.Message,
                data = ex.Data,
            };
            await context.Response.WriteAsync(JsonSerializer.Serialize(payload));
        }
        catch (InvoiceDraftSubmissionConflictException ex)
        {
            await Results.Problem(
                statusCode: StatusCodes.Status409Conflict,
                title: "Invoice submission conflict",
                detail: ex.Message,
                instance: context.Request.Path.Value).ExecuteAsync(context);
        }
        catch (AssetInvalidTransitionException ex)
        {
            logger.LogInformation(ex, "An asset operation was rejected by its lifecycle rules.");
            context.Response.StatusCode = StatusCodes.Status409Conflict;
            context.Response.ContentType = "application/problem+json";
            await context.Response.WriteAsync(JsonSerializer.Serialize(new
            {
                status = StatusCodes.Status409Conflict,
                title = "Asset transition conflict",
                detail = ex.Message,
                code = "asset_invalid_transition",
                instance = context.Request.Path.Value,
            }));
        }
        catch (AssetConcurrencyConflictException ex)
        {
            logger.LogInformation(ex, "An asset operation used a stale concurrency token.");
            context.Response.StatusCode = StatusCodes.Status409Conflict;
            context.Response.ContentType = "application/problem+json";
            await context.Response.WriteAsync(JsonSerializer.Serialize(new
            {
                status = StatusCodes.Status409Conflict,
                title = "Asset concurrency conflict",
                detail = ex.Message,
                code = "asset_concurrency_conflict",
                instance = context.Request.Path.Value,
            }));
        }
        catch (ActivityCatalogConflictException ex)
        {
            logger.LogInformation(ex, "An activity catalog operation was rejected due to a conflict.");
            context.Response.StatusCode = StatusCodes.Status409Conflict;
            context.Response.ContentType = "application/problem+json";
            await context.Response.WriteAsync(JsonSerializer.Serialize(new
            {
                status = StatusCodes.Status409Conflict,
                title = "Activity catalog conflict",
                detail = ex.Message,
                instance = context.Request.Path.Value,
            }));
        }
        catch (ProductCatalogConflictException ex)
        {
            logger.LogInformation(ex, "A product catalog operation was rejected due to a conflict.");
            context.Response.StatusCode = StatusCodes.Status409Conflict;
            context.Response.ContentType = "application/problem+json";
            await context.Response.WriteAsync(JsonSerializer.Serialize(new
            {
                status = StatusCodes.Status409Conflict,
                title = "Product catalog conflict",
                detail = ex.Message,
                instance = context.Request.Path.Value,
            }));
        }
        catch (TerritorialStructureConflictException ex)
        {
            logger.LogInformation(ex, "A territorial structure operation was rejected due to a conflict.");
            context.Response.StatusCode = StatusCodes.Status409Conflict;
            context.Response.ContentType = "application/problem+json";
            await context.Response.WriteAsync(JsonSerializer.Serialize(new
            {
                status = StatusCodes.Status409Conflict,
                title = "Territorial structure conflict",
                detail = ex.Message,
                instance = context.Request.Path.Value,
            }));
        }
        catch (RetailerListingConflictException ex)
        {
            logger.LogInformation(ex, "A retailer listing operation was rejected due to a conflict.");
            context.Response.StatusCode = StatusCodes.Status409Conflict;
            context.Response.ContentType = "application/problem+json";
            await context.Response.WriteAsync(JsonSerializer.Serialize(new
            {
                status = StatusCodes.Status409Conflict,
                title = "Retailer listing conflict",
                detail = ex.Message,
                instance = context.Request.Path.Value,
            }));
        }
        catch (RetailerConflictException ex)
        {
            logger.LogInformation(ex, "A retailer operation was rejected due to a conflict.");
            context.Response.StatusCode = StatusCodes.Status409Conflict;
            context.Response.ContentType = "application/problem+json";
            await context.Response.WriteAsync(JsonSerializer.Serialize(new
            {
                status = StatusCodes.Status409Conflict,
                title = "Retailer conflict",
                detail = ex.Message,
                instance = context.Request.Path.Value,
            }));
        }
        catch (RetailerExtractionProfileConflictException ex)
        {
            logger.LogInformation(
                ex,
                "A retailer extraction-profile operation was rejected due to a conflict.");
            context.Response.StatusCode = StatusCodes.Status409Conflict;
            context.Response.ContentType = "application/problem+json";
            await context.Response.WriteAsync(JsonSerializer.Serialize(new
            {
                status = StatusCodes.Status409Conflict,
                title = "Retailer extraction profile conflict",
                detail = ex.Message,
                instance = context.Request.Path.Value,
            }));
        }
        catch (RetailerExtractionException ex)
        {
            var (status, title, category) = ex.Kind switch
            {
                RetailerExtractionFailureKind.Security => (
                    StatusCodes.Status422UnprocessableEntity,
                    "Extraction URL rejected",
                    "security"),
                RetailerExtractionFailureKind.Network => (
                    StatusCodes.Status502BadGateway,
                    "Remote page unavailable",
                    "network"),
                RetailerExtractionFailureKind.Content => (
                    StatusCodes.Status502BadGateway,
                    "Remote content rejected",
                    "content"),
                RetailerExtractionFailureKind.Timeout => (
                    StatusCodes.Status504GatewayTimeout,
                    "Extraction test timed out",
                    "timeout"),
                _ => throw new ArgumentOutOfRangeException()
            };
            context.Response.StatusCode = status;
            context.Response.ContentType = "application/problem+json";
            await context.Response.WriteAsync(JsonSerializer.Serialize(new
            {
                status,
                title,
                detail = ex.Message,
                category,
                instance = context.Request.Path.Value,
            }));
        }
        catch (RetailerPriceCollectionConflictException ex)
        {
            logger.LogInformation(ex, "A retailer price-collection run was rejected.");
            context.Response.StatusCode = StatusCodes.Status409Conflict;
            context.Response.ContentType = "application/problem+json";
            await context.Response.WriteAsync(JsonSerializer.Serialize(new
            {
                status = StatusCodes.Status409Conflict,
                title = "Retailer price collection conflict",
                detail = ex.Message,
                instance = context.Request.Path.Value,
            }));
        }
        catch (PersonConflictException ex)
        {
            logger.LogInformation(ex, "A Person operation was rejected due to retained references.");
            context.Response.StatusCode = StatusCodes.Status409Conflict;
            context.Response.ContentType = "application/problem+json";
            await context.Response.WriteAsync(JsonSerializer.Serialize(new
            {
                status = StatusCodes.Status409Conflict,
                title = "Person conflict",
                detail = ex.Message,
                instance = context.Request.Path.Value,
            }));
        }
        catch (OfferConflictException ex)
        {
            logger.LogInformation(ex, "An offer operation was rejected due to its lifecycle state.");
            context.Response.StatusCode = StatusCodes.Status409Conflict;
            context.Response.ContentType = "application/problem+json";
            await context.Response.WriteAsync(JsonSerializer.Serialize(new
            {
                status = StatusCodes.Status409Conflict,
                title = "Offer conflict",
                detail = ex.Message,
                instance = context.Request.Path.Value,
            }));
        }
        catch (ProposalConflictException ex)
        {
            logger.LogInformation(ex, "A Proposal operation was rejected due to its lifecycle or snapshot state.");
            context.Response.StatusCode = StatusCodes.Status409Conflict;
            context.Response.ContentType = "application/problem+json";
            await context.Response.WriteAsync(JsonSerializer.Serialize(new
            {
                status = StatusCodes.Status409Conflict,
                title = "Proposal conflict",
                detail = ex.Message,
                instance = context.Request.Path.Value,
            }));
        }
        catch (WorkPlanConflictException ex)
        {
            await Results.Problem(
                statusCode: StatusCodes.Status409Conflict,
                title: "Work Plan conflict",
                detail: ex.Message,
                instance: context.Request.Path.Value).ExecuteAsync(context);
        }
        catch (InsuranceConflictException ex)
        {
            context.Response.StatusCode = StatusCodes.Status409Conflict;
            context.Response.ContentType = "application/problem+json";
            await context.Response.WriteAsync(JsonSerializer.Serialize(new
            {
                status = StatusCodes.Status409Conflict,
                title = "Insurance conflict",
                detail = ex.Message,
                instance = context.Request.Path.Value,
            }));
        }
        catch (Exception ex) when (ex is InsuranceDocumentStorageException or InsuranceDocumentSaveException)
        {
            logger.LogWarning(ex, "The insurance document operation failed.");
            var status = ex is InsuranceDocumentStorageException
                ? StatusCodes.Status502BadGateway : StatusCodes.Status500InternalServerError;
            context.Response.StatusCode = status;
            context.Response.ContentType = "application/problem+json";
            await context.Response.WriteAsync(JsonSerializer.Serialize(new
            {
                status,
                title = ex.Message,
                instance = context.Request.Path.Value,
            }));
        }
        catch (UnauthorizedAccessException)
        {
            context.Response.StatusCode = StatusCodes.Status401Unauthorized;
        }
        catch (ForbiddenAccessException)
        {
            context.Response.StatusCode = StatusCodes.Status403Forbidden;
        }
        catch (CameraStreamConfigurationException)
        {
            context.Response.StatusCode = StatusCodes.Status422UnprocessableEntity;
            context.Response.ContentType = "application/problem+json";
            await context.Response.WriteAsync(JsonSerializer.Serialize(new
            {
                status = StatusCodes.Status422UnprocessableEntity,
                title = "Unsupported camera stream configuration",
                detail = "The camera does not have a supported live-stream configuration.",
                instance = context.Request.Path.Value,
            }));
        }
        catch (MediaMtxGatewayUnavailableException)
        {
            logger.LogWarning("A MediaMTX gateway request failed.");
            context.Response.StatusCode = StatusCodes.Status502BadGateway;
            context.Response.ContentType = "application/problem+json";
            await context.Response.WriteAsync(JsonSerializer.Serialize(new
            {
                status = StatusCodes.Status502BadGateway,
                title = "Live-stream gateway unavailable",
                detail = "The live-stream gateway could not prepare the requested stream.",
                instance = context.Request.Path.Value,
            }));
        }
        catch (CameraCommunicationException ex)
        {
            logger.LogWarning(ex, "A camera communication request failed.");
            context.Response.StatusCode = StatusCodes.Status502BadGateway;
            context.Response.ContentType = "application/problem+json";

            await context.Response.WriteAsync(JsonSerializer.Serialize(new
            {
                status = StatusCodes.Status502BadGateway,
                title = "Camera unavailable",
                detail = "The camera did not accept the request.",
                instance = context.Request.Path.Value,
            }));
        }
        catch (Exception ex)
        {
            context.Response.StatusCode = StatusCodes.Status500InternalServerError;
            context.Response.Headers.Append("content-type", "application/json");

            var errorCode = ToUnderscoreCase(ex.GetType().Name.Replace("Exception", string.Empty));
            var json = JsonSerializer.Serialize(
                new { ErrorCode = errorCode, ErrorMessage = ex.Message }
            );
            await context.Response.WriteAsync(json);
        }
    }

    private static string ToUnderscoreCase(string value) =>
        string.Concat(
                (value ?? string.Empty).Select((x, i) =>
                    i > 0 && char.IsUpper(x) && !char.IsUpper(value![i - 1])
                        ? $"_{x}"
                        : x.ToString()
                )
            )
            .ToLower();
}
