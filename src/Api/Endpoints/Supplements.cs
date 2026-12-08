using Api.SeedWork;
using Application.SeedWork.Security;
using Application.WorkPlans;
using Microsoft.AspNetCore.Http.HttpResults;

namespace Api.Endpoints;

public sealed class Supplements : EndpointGroupBase
{
    internal sealed class ValidationMetadata;

    public override void Map(WebApplication app)
    {
        var admin = app.MapGroup("/sites/{siteId:guid}/work-plans/{proposalId:guid}/supplements")
            .WithTags("Supplements").RequireAuthorization(AuthorizationPolicies.Administrator)
            .WithMetadata(new ValidationMetadata());

        admin.MapGet("", async (Guid siteId, Guid proposalId, ISupplementService service, CancellationToken token) =>
                TypedResults.Ok(await service.ListSupplementsAsync(siteId, proposalId, token)))
            .WithName("ListSupplements").WithSummary("List all supplements for an accepted revision")
            .Produces(404);
        admin.MapGet("/{id:guid}", async (Guid siteId, Guid proposalId, Guid id, ISupplementService service, CancellationToken token) =>
                TypedResults.Ok(await service.GetSupplementAsync(siteId, proposalId, id, token)))
            .WithName("GetSupplement").WithSummary("Get a supplement and its purchase history")
            .Produces(404);
        admin.MapPost("", Create)
            .WithName("CreateSupplement").WithSummary("Create a draft supplement")
            .ProducesValidationProblem().Produces(404).ProducesProblem(409);
        admin.MapPut("/{id:guid}", async (Guid siteId, Guid proposalId, Guid id, SupplementDraftRequest request,
                ISupplementService service, CancellationToken token) =>
                TypedResults.Ok(await service.SaveSupplementAsync(siteId, proposalId, id, request, token)))
            .WithName("SaveSupplement").WithSummary("Save the current supplement draft")
            .ProducesValidationProblem().Produces(404).ProducesProblem(409);
        admin.MapDelete("/{id:guid}", async (Guid siteId, Guid proposalId, Guid id, Guid version,
                ISupplementService service, CancellationToken token) =>
            {
                await service.DeleteSupplementAsync(siteId, proposalId, id, version, token);
                return TypedResults.NoContent();
            })
            .WithName("DeleteSupplement").WithSummary("Discard an unsent supplement draft")
            .Produces(404).ProducesProblem(409);
        admin.MapGet("/{id:guid}/review", async (Guid siteId, Guid proposalId, Guid id,
                ISupplementService service, CancellationToken token) =>
                TypedResults.Ok(await service.ReviewSupplementAsync(siteId, proposalId, id, token)))
            .WithName("ReviewSupplement").WithSummary("Review the current terms and Work Plan effects before sending")
            .ProducesValidationProblem().Produces(404).ProducesProblem(409);
        admin.MapPatch("/{id:guid}/send", async (Guid siteId, Guid proposalId, Guid id, SendSupplementRequest request,
                ISupplementService service, CancellationToken token) =>
                TypedResults.Ok(await service.SendSupplementAsync(siteId, proposalId, id, request, token)))
            .WithName("SendSupplement").WithSummary("Send the reviewed supplement to the Proposal recipient")
            .ProducesValidationProblem().Produces(404).ProducesProblem(409);
        admin.MapPatch("/{id:guid}/withdraw", async (Guid siteId, Guid proposalId, Guid id,
                ISupplementService service, CancellationToken token) =>
                TypedResults.Ok(await service.WithdrawSupplementAsync(siteId, proposalId, id, token)))
            .WithName("WithdrawSupplement").WithSummary("Withdraw a supplement awaiting a response")
            .Produces(404).ProducesProblem(409);

        app.MapPatch("/client/sites/{siteId:guid}/proposals/{proposalId:guid}/supplements/{id:guid}/response",
                async (Guid siteId, Guid proposalId, Guid id, DecideSupplementRequest request,
                    ISupplementService service, CancellationToken token) =>
                    TypedResults.Ok(await service.DecideSupplementAsync(siteId, proposalId, id, request, token)))
            .RequireAuthorization().WithTags("Client Proposals").WithMetadata(new ValidationMetadata())
            .WithName("DecideSupplement").WithSummary("Approve or decline a supplement addressed to the current user")
            .ProducesValidationProblem().Produces(404).ProducesProblem(409);
    }

    private static async Task<Created<AdminSupplement>> Create(Guid siteId, Guid proposalId,
        SupplementDraftRequest request, ISupplementService service, CancellationToken token)
    {
        var item = await service.CreateSupplementAsync(siteId, proposalId, request, token);
        return TypedResults.Created($"/sites/{siteId}/work-plans/{proposalId}/supplements/{item.Details.Id}", item);
    }
}
