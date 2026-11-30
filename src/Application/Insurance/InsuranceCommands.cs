using Ardalis.GuardClauses;
using Domain.Entities;
using Domain.SeedWork.Enums;
using MediatR;
using Microsoft.EntityFrameworkCore;

namespace Application.Insurance;

public sealed record RegisterInsurancePolicyCommand(Guid SiteId, InsurancePolicyInput Input)
    : IRequest<InsurancePolicyResponse>;

public sealed record UpdateInsurancePolicyCommand(Guid SiteId, Guid PolicyId, InsurancePolicyInput Input)
    : IRequest<InsurancePolicyResponse>;

public sealed record VoidInsurancePolicyCommand(Guid SiteId, Guid PolicyId) : IRequest<InsurancePolicyResponse>;

public sealed record SubmitInsuranceRequestCommand(Guid SiteId, SubmitInsuranceRequestInput Input)
    : IRequest<InsuranceRequestResponse>;

public sealed record ChangeInsuranceRequestStatusCommand(Guid SiteId, Guid RequestId, ChangeInsuranceRequestStatusInput Input)
    : IRequest<DashboardInsuranceRequestResponse>;

internal sealed class InsuranceCommandHandler(IInsuranceStore store, InsuranceAccess access, TimeProvider clock)
    : IRequestHandler<RegisterInsurancePolicyCommand, InsurancePolicyResponse>,
      IRequestHandler<UpdateInsurancePolicyCommand, InsurancePolicyResponse>,
      IRequestHandler<VoidInsurancePolicyCommand, InsurancePolicyResponse>,
      IRequestHandler<SubmitInsuranceRequestCommand, InsuranceRequestResponse>,
      IRequestHandler<ChangeInsuranceRequestStatusCommand, DashboardInsuranceRequestResponse>
{
    public Task<InsurancePolicyResponse> Handle(
        RegisterInsurancePolicyCommand command,
        CancellationToken cancellationToken) =>
        store.InTransactionAsync(async () =>
        {
            await access.RequireSiteAsync(command.SiteId, InsuranceSiteAccess.Manage, cancellationToken);
            InsuranceValidation.ValidatePolicy(command.Input);
            var now = clock.GetUtcNow();
            var policy = RegisterPolicy(command.SiteId, command.Input, access.UserId, now);
            await store.SaveChangesAsync(cancellationToken);
            return InsuranceReadModels.Policy(policy, InsuranceReadModels.Today(now));
        }, cancellationToken);

    public Task<InsurancePolicyResponse> Handle(
        UpdateInsurancePolicyCommand command,
        CancellationToken cancellationToken) =>
        store.InTransactionAsync(async () =>
        {
            await access.RequireSiteAsync(command.SiteId, InsuranceSiteAccess.Manage, cancellationToken);
            var policy = await GetPolicyAsync(command.SiteId, command.PolicyId, cancellationToken);
            EnsureEditable(policy);
            InsuranceValidation.ValidatePolicy(command.Input);
            var now = clock.GetUtcNow();
            ApplyPolicyDetails(policy, command.Input, access.UserId, now);
            await store.SaveChangesAsync(cancellationToken);
            return InsuranceReadModels.Policy(policy, InsuranceReadModels.Today(now));
        }, cancellationToken);

    public Task<InsurancePolicyResponse> Handle(VoidInsurancePolicyCommand command, CancellationToken cancellationToken) =>
        store.InTransactionAsync(async () =>
        {
            await access.RequireSiteAsync(command.SiteId, InsuranceSiteAccess.Manage, cancellationToken);
            var policy = await GetPolicyAsync(command.SiteId, command.PolicyId, cancellationToken);
            EnsureEditable(policy);
            var now = clock.GetUtcNow();
            policy.Void(access.UserId, now);
            await store.SaveChangesAsync(cancellationToken);
            return InsuranceReadModels.Policy(policy, InsuranceReadModels.Today(now));
        }, cancellationToken);

    public Task<InsuranceRequestResponse> Handle(
        SubmitInsuranceRequestCommand command,
        CancellationToken cancellationToken) =>
        store.InTransactionAsync(async () =>
        {
            var site = await access.RequireSiteAsync(command.SiteId, InsuranceSiteAccess.PrimaryClient, cancellationToken);
            var input = command.Input;
            InsuranceValidation.ValidateRequest(input);
            if (input.RenewalOfPolicyId is Guid renewalOfPolicyId)
            {
                var sourcePolicy = await GetPolicyAsync(command.SiteId, renewalOfPolicyId, cancellationToken);
                if (sourcePolicy.VoidedAt.HasValue)
                {
                    throw new InsuranceConflictException("A voided policy cannot be renewed.");
                }
            }

            var now = clock.GetUtcNow();
            var request = new SiteInsuranceRequest(
                site.Id,
                site.Address.Value,
                access.UserId,
                input.Coverage,
                input.ContactPhone.Trim(),
                InsuranceValidation.OptionalText(input.Note),
                input.RenewalOfPolicyId,
                now);
            store.Requests.Add(request);
            await store.SaveChangesAsync(cancellationToken);
            return InsuranceReadModels.Request(request, null, InsuranceReadModels.Today(now));
        }, cancellationToken);

    public Task<DashboardInsuranceRequestResponse> Handle(
        ChangeInsuranceRequestStatusCommand command,
        CancellationToken cancellationToken) =>
        store.InTransactionAsync(async () =>
        {
            var site = await access.RequireSiteAsync(command.SiteId, InsuranceSiteAccess.Manage, cancellationToken);
            var request = await store.Requests.SingleOrDefaultAsync(
                item => item.SiteId == command.SiteId && item.Id == command.RequestId,
                cancellationToken)
                ?? throw new NotFoundException(nameof(SiteInsuranceRequest), command.RequestId.ToString());
            var input = command.Input;
            InsuranceValidation.ValidateTransition(input);
            var now = clock.GetUtcNow();
            var actorId = access.UserId;
            if (input.Status == InsuranceRequestStatus.InProgress && request.Status == InsuranceRequestStatus.Submitted)
            {
                request.Take(actorId, now);
            }
            else if ((input.Status is InsuranceRequestStatus.PolicyIssued or InsuranceRequestStatus.ClosedWithoutPolicy)
                && request.Status == InsuranceRequestStatus.InProgress)
            {
                var policy = await GetResultPolicyAsync(request, input, actorId, now, cancellationToken);
                request.Close(policy, actorId, now);
            }
            else
            {
                throw new InsuranceConflictException("The requested status transition is no longer available.");
            }

            await store.SaveChangesAsync(cancellationToken);
            return InsuranceReadModels.DashboardRequest(
                site.Name.Value, request, request.ResultPolicy, InsuranceReadModels.Today(now));
        }, cancellationToken);

    private async Task<SiteInsurancePolicy?> GetResultPolicyAsync(
        SiteInsuranceRequest request,
        ChangeInsuranceRequestStatusInput input,
        string actorId,
        DateTimeOffset now,
        CancellationToken cancellationToken)
    {
        if (input.Policy is not null)
        {
            return RegisterPolicy(request.SiteId, input.Policy, actorId, now);
        }

        if (input.PolicyId is not Guid policyId)
        {
            return null;
        }

        var policy = await GetPolicyAsync(request.SiteId, policyId, cancellationToken);
        if (policy.VoidedAt.HasValue || request.RenewalOfPolicyId == policyId)
        {
            throw new InsuranceConflictException("The policy cannot be linked as the result of this request.");
        }

        if (await store.Requests.AnyAsync(
            item => item.SiteId == request.SiteId && item.ResultPolicyId == policyId,
            cancellationToken))
        {
            throw new InsuranceConflictException("The policy already closed another request.");
        }

        return policy;
    }

    private async Task<SiteInsurancePolicy> GetPolicyAsync(Guid siteId, Guid policyId, CancellationToken cancellationToken) =>
        await store.Policies.SingleOrDefaultAsync(policy => policy.SiteId == siteId && policy.Id == policyId, cancellationToken)
        ?? throw new NotFoundException(nameof(SiteInsurancePolicy), policyId.ToString());

    private SiteInsurancePolicy RegisterPolicy(Guid siteId, InsurancePolicyInput input, string actorId, DateTimeOffset now)
    {
        var policy = new SiteInsurancePolicy(siteId, actorId, now);
        ApplyPolicyDetails(policy, input, actorId, now);
        store.Policies.Add(policy);
        return policy;
    }

    private static void ApplyPolicyDetails(
        SiteInsurancePolicy policy,
        InsurancePolicyInput input,
        string actorId,
        DateTimeOffset now) =>
        policy.SetDetails(
            input.Insurer.Trim(),
            input.PolicyNumber.Trim(),
            input.Coverage,
            InsuranceValidation.OptionalText(input.CoverageDescription),
            input.StartDate,
            input.EndDate,
            InsuranceValidation.OptionalText(input.ClaimsPhone),
            actorId,
            now);

    private static void EnsureEditable(SiteInsurancePolicy policy)
    {
        if (policy.VoidedAt.HasValue)
        {
            throw new InsuranceConflictException("The policy has been voided.");
        }
    }
}
