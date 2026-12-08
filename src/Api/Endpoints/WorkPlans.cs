using Api.SeedWork;
using Application.SeedWork.Security;
using Application.WorkPlans;
using Microsoft.AspNetCore.Http.HttpResults;

namespace Api.Endpoints;

public sealed class WorkPlans : EndpointGroupBase
{
    public override void Map(WebApplication app)
    {
        app.MapGet("/my-work-plans", async (IWorkPlanService service, CancellationToken token) =>
                TypedResults.Ok(await service.ListAsync(null, token)))
            .RequireAuthorization(AuthorizationPolicies.AdministratorOrWorker)
            .WithTags("Work Plans").WithName("GetMyWorkPlans")
            .WithSummary("List the Work Plans assigned to the current Worker");

        var site = app.MapGroup("/sites/{siteId:guid}/work-plans").WithTags("Work Plans");
        site.MapGet("", async (Guid siteId, IWorkPlanService service, CancellationToken token) =>
                TypedResults.Ok(await service.ListAsync(siteId, token)))
            .RequireAuthorization(AuthorizationPolicies.Administrator)
            .WithName("GetSiteWorkPlans").WithSummary("List the accepted Proposal revisions for a Site")
            .Produces(404);

        var plan = site.MapGroup("/{proposalId:guid}");
        plan.MapGet("", async (Guid siteId, Guid proposalId, IWorkPlanService service, CancellationToken token) =>
                TypedResults.Ok(await service.GetAsync(siteId, proposalId, token)))
            .RequireAuthorization(AuthorizationPolicies.AdministratorOrWorker)
            .WithName("GetWorkPlan").WithSummary("Get the Work Plan for one accepted revision")
            .Produces(404);
        plan.MapPut("", Open)
            .RequireAuthorization(AuthorizationPolicies.Administrator)
            .WithName("OpenWorkPlan").WithSummary("Create the missing Work Plan for a legacy accepted revision")
            .Produces(404).ProducesProblem(409);

        plan.MapPut("/assignee", async (
                Guid siteId, Guid proposalId, AssignWorkRequest request, IWorkPlanService service, CancellationToken token) =>
            {
                await service.AssignAsync(siteId, proposalId, request, token);
                return TypedResults.NoContent();
            }).RequireAuthorization(AuthorizationPolicies.Administrator)
            .WithName("AssignWorkPlan").WithSummary("Assign responsibility for a Work Plan")
            .Produces(400).Produces(404).ProducesProblem(409);
        plan.MapPatch("/start", async (
                Guid siteId, Guid proposalId, StartWorkRequest request, IWorkPlanService service, CancellationToken token) =>
            {
                await service.StartAsync(siteId, proposalId, request, token);
                return TypedResults.NoContent();
            }).RequireAuthorization(AuthorizationPolicies.AdministratorOrWorker)
            .WithName("StartWorkPlan").WithSummary("Record the assignee's confirmation that work started")
            .Produces(403).Produces(404).ProducesProblem(409);
        plan.MapPut("/progress/{rowId:guid}", async (
                Guid siteId, Guid proposalId, Guid rowId, UpdateWorkProgressRequest request,
                IWorkPlanService service, CancellationToken token) =>
            {
                await service.ProgressAsync(siteId, proposalId, rowId, request, token);
                return TypedResults.NoContent();
            }).RequireAuthorization(AuthorizationPolicies.AdministratorOrWorker)
            .WithName("UpdateWorkPlanProgress").WithSummary("Save the progress and note for one activity row")
            .Produces(400).Produces(404).ProducesProblem(409);

        var purchasing = plan.MapGroup("/purchasing").RequireAuthorization(AuthorizationPolicies.Administrator);
        purchasing.MapPost("/preview", async (
                Guid siteId, Guid proposalId, PurchasePreviewRequest request, IWorkPlanService service, CancellationToken token) =>
                TypedResults.Ok(await service.PreviewAsync(siteId, proposalId, request, token)))
            .WithName("PreviewWorkPlanPurchases").WithSummary("Compare suppliers and project selected purchase changes")
            .Produces(400).Produces(404).ProducesProblem(409);
        purchasing.MapPut("/confirmation", async (
                Guid siteId, Guid proposalId, ConfirmPurchaseRequest request, IWorkPlanService service, CancellationToken token) =>
            {
                await service.ConfirmAsync(siteId, proposalId, request, token);
                return TypedResults.NoContent();
            }).WithName("ConfirmWorkPlanPurchases").WithSummary("Apply only the explicitly reviewed purchase changes")
            .Produces(400).Produces(404).ProducesProblem(409);
        purchasing.MapPatch("/rows/{materialId:guid}/status", async (
                Guid siteId, Guid proposalId, Guid materialId, UpdatePurchaseStatusRequest request,
                IWorkPlanService service, CancellationToken token) =>
            {
                await service.AdvanceAsync(siteId, proposalId, materialId, request, token);
                return TypedResults.NoContent();
            }).WithName("AdvanceWorkPlanPurchaseStatus").WithSummary("Mark a purchase row Ordered or Delivered")
            .Produces(400).Produces(404).ProducesProblem(409);
        purchasing.MapPatch("/allocations/{allocationId:guid}/status", async (
                Guid siteId, Guid proposalId, Guid allocationId, UpdatePurchaseStatusRequest request,
                IWorkPlanService service, CancellationToken token) =>
            {
                await service.AdvanceAllocationAsync(siteId, proposalId, allocationId, request, token);
                return TypedResults.NoContent();
            }).WithName("AdvancePurchaseAllocationStatus").WithSummary("Mark a specific allocation Ordered or Delivered")
            .Produces(400).Produces(404).ProducesProblem(409);
    }

    private static async Task<Results<Created, NoContent>> Open(
        Guid siteId, Guid proposalId, IWorkPlanService service, CancellationToken token)
    {
        if (await service.OpenAsync(siteId, proposalId, token))
        {
            return TypedResults.Created($"/sites/{siteId}/work-plans/{proposalId}");
        }

        return TypedResults.NoContent();
    }
}
