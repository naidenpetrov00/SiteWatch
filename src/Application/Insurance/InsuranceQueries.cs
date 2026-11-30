using Application.SeedWork.Models;
using Ardalis.GuardClauses;
using Domain.Entities;
using Domain.SeedWork.Enums;
using MediatR;
using Microsoft.EntityFrameworkCore;

namespace Application.Insurance;

public sealed record ListInsurancePoliciesQuery(Guid SiteId, string? View)
    : IRequest<IReadOnlyList<InsurancePolicyResponse>>;

public sealed record GetInsurancePolicyQuery(Guid SiteId, Guid PolicyId) : IRequest<InsurancePolicyResponse>;

public sealed record ListClientInsuranceRequestsQuery(Guid SiteId) : IRequest<IReadOnlyList<InsuranceRequestResponse>>;

public sealed record GetClientInsuranceRequestQuery(Guid SiteId, Guid RequestId) : IRequest<InsuranceRequestResponse>;

public sealed record GetDashboardInsuranceRequestQuery(Guid SiteId, Guid RequestId)
    : IRequest<DashboardInsuranceRequestResponse>;

public sealed record ListDashboardInsuranceRequestsQuery(int PageIndex, int PageSize, Guid? SiteId, string? Status)
    : IRequest<PagedResult<DashboardInsuranceRequestResponse>>;

public sealed record ListDashboardInsuranceSitesQuery : IRequest<IReadOnlyList<DashboardInsuranceSiteResponse>>;

public sealed record ListExpiringInsurancePoliciesQuery(int PageIndex, int PageSize)
    : IRequest<PagedResult<ExpiringInsurancePolicyResponse>>;

internal sealed class InsuranceQueryHandler(IInsuranceStore store, InsuranceAccess access, TimeProvider clock)
    : IRequestHandler<ListInsurancePoliciesQuery, IReadOnlyList<InsurancePolicyResponse>>,
      IRequestHandler<GetInsurancePolicyQuery, InsurancePolicyResponse>,
      IRequestHandler<ListClientInsuranceRequestsQuery, IReadOnlyList<InsuranceRequestResponse>>,
      IRequestHandler<GetClientInsuranceRequestQuery, InsuranceRequestResponse>,
      IRequestHandler<GetDashboardInsuranceRequestQuery, DashboardInsuranceRequestResponse>,
      IRequestHandler<ListDashboardInsuranceRequestsQuery, PagedResult<DashboardInsuranceRequestResponse>>,
      IRequestHandler<ListDashboardInsuranceSitesQuery, IReadOnlyList<DashboardInsuranceSiteResponse>>,
      IRequestHandler<ListExpiringInsurancePoliciesQuery, PagedResult<ExpiringInsurancePolicyResponse>>
{
    public async Task<IReadOnlyList<InsurancePolicyResponse>> Handle(
        ListInsurancePoliciesQuery query,
        CancellationToken cancellationToken)
    {
        await access.RequireSiteAsync(query.SiteId, InsuranceSiteAccess.ReadPolicy, cancellationToken);
        var today = Today;
        var policies = store.Policies.AsNoTracking().Where(policy => policy.SiteId == query.SiteId);
        policies = query.View?.ToLowerInvariant() switch
        {
            null or "all" => policies,
            "current" => policies.Where(policy => policy.VoidedAt == null && policy.StartDate <= today && policy.EndDate >= today),
            "upcoming" => policies.Where(policy => policy.VoidedAt == null && policy.StartDate > today),
            "history" => policies.Where(policy => policy.VoidedAt != null || policy.EndDate < today),
            _ => throw InsuranceValidation.Invalid("view", "Use all, current, upcoming or history.")
        };

        var items = await policies.OrderByDescending(policy => policy.StartDate)
            .ThenByDescending(policy => policy.EndDate)
            .ThenBy(policy => policy.Id)
            .ToListAsync(cancellationToken);
        return items.Select(policy => InsuranceReadModels.Policy(policy, today)).ToList();
    }

    public async Task<InsurancePolicyResponse> Handle(GetInsurancePolicyQuery query, CancellationToken cancellationToken)
    {
        await access.RequireSiteAsync(query.SiteId, InsuranceSiteAccess.ReadPolicy, cancellationToken);
        var policy = await store.Policies.AsNoTracking().SingleOrDefaultAsync(
            policy => policy.SiteId == query.SiteId && policy.Id == query.PolicyId,
            cancellationToken)
            ?? throw new NotFoundException(nameof(SiteInsurancePolicy), query.PolicyId.ToString());
        return InsuranceReadModels.Policy(policy, Today);
    }

    public async Task<IReadOnlyList<InsuranceRequestResponse>> Handle(
        ListClientInsuranceRequestsQuery query,
        CancellationToken cancellationToken)
    {
        var requests = await ClientRequestsAsync(query.SiteId, cancellationToken);
        var items = await requests.OrderByDescending(request => request.Created)
            .ThenBy(request => request.Id)
            .ToListAsync(cancellationToken);
        var today = Today;
        return items.Select(request => InsuranceReadModels.Request(request, request.ResultPolicy, today)).ToList();
    }

    public async Task<InsuranceRequestResponse> Handle(
        GetClientInsuranceRequestQuery query,
        CancellationToken cancellationToken)
    {
        var requests = await ClientRequestsAsync(query.SiteId, cancellationToken);
        var request = await requests.SingleOrDefaultAsync(item => item.Id == query.RequestId, cancellationToken)
            ?? throw new NotFoundException(nameof(SiteInsuranceRequest), query.RequestId.ToString());
        return InsuranceReadModels.Request(request, request.ResultPolicy, Today);
    }

    public async Task<DashboardInsuranceRequestResponse> Handle(
        GetDashboardInsuranceRequestQuery query,
        CancellationToken cancellationToken)
    {
        var site = await access.RequireSiteAsync(query.SiteId, InsuranceSiteAccess.Manage, cancellationToken);
        var request = await store.Requests.AsNoTracking().Include(item => item.ResultPolicy)
            .SingleOrDefaultAsync(item => item.SiteId == query.SiteId && item.Id == query.RequestId, cancellationToken)
            ?? throw new NotFoundException(nameof(SiteInsuranceRequest), query.RequestId.ToString());
        return InsuranceReadModels.DashboardRequest(site.Name.Value, request, request.ResultPolicy, Today);
    }

    public async Task<PagedResult<DashboardInsuranceRequestResponse>> Handle(
        ListDashboardInsuranceRequestsQuery query,
        CancellationToken cancellationToken)
    {
        InsuranceValidation.ValidatePage(query.PageIndex, query.PageSize);
        var sites = await access.GetDashboardSitesAsync(cancellationToken);
        var siteIds = sites.Select(site => site.Id);
        var source = store.Requests.AsNoTracking().Where(request => siteIds.Contains(request.SiteId));
        var filtered = query.SiteId is Guid siteId ? source.Where(request => request.SiteId == siteId) : source;
        if (query.Status is null)
        {
            filtered = filtered.Where(request => request.Status == InsuranceRequestStatus.Submitted
                || request.Status == InsuranceRequestStatus.InProgress);
        }
        else if (!query.Status.Equals("all", StringComparison.OrdinalIgnoreCase))
        {
            if (!Enum.TryParse<InsuranceRequestStatus>(query.Status, ignoreCase: true, out var status)
                || !Enum.IsDefined(status)
                || !query.Status.Equals(status.ToString(), StringComparison.OrdinalIgnoreCase))
            {
                throw InsuranceValidation.Invalid("status", "Use all or a supported insurance request status.");
            }

            filtered = filtered.Where(request => request.Status == status);
        }

        var totalCount = await source.CountAsync(cancellationToken);
        var filteredCount = await filtered.CountAsync(cancellationToken);
        var items = await filtered.OrderBy(request => request.Created)
            .ThenBy(request => request.Id)
            .Skip(query.PageIndex * query.PageSize)
            .Take(query.PageSize)
            .Select(request => new { Request = request, request.ResultPolicy, SiteName = request.Site.Name.Value })
            .ToListAsync(cancellationToken);
        var today = Today;
        return new PagedResult<DashboardInsuranceRequestResponse>(
            items.Select(item => InsuranceReadModels.DashboardRequest(
                item.SiteName, item.Request, item.ResultPolicy, today)).ToList(),
            filteredCount,
            totalCount);
    }

    public async Task<IReadOnlyList<DashboardInsuranceSiteResponse>> Handle(
        ListDashboardInsuranceSitesQuery query,
        CancellationToken cancellationToken)
    {
        var sites = await access.GetDashboardSitesAsync(cancellationToken);
        return await sites.AsNoTracking()
            .OrderBy(site => site.Name.Value)
            .ThenBy(site => site.Id)
            .Select(site => new DashboardInsuranceSiteResponse(site.Id, site.NumberId, site.Name.Value, site.Address.Value))
            .ToListAsync(cancellationToken);
    }

    public async Task<PagedResult<ExpiringInsurancePolicyResponse>> Handle(
        ListExpiringInsurancePoliciesQuery query,
        CancellationToken cancellationToken)
    {
        InsuranceValidation.ValidatePage(query.PageIndex, query.PageSize);
        var sites = await access.GetDashboardSitesAsync(cancellationToken);
        var siteIds = sites.Select(site => site.Id);
        var today = Today;
        var through = today.AddDays(30);
        var expiring = store.Policies.AsNoTracking().Where(policy =>
            siteIds.Contains(policy.SiteId) && policy.VoidedAt == null
            && policy.EndDate >= today && policy.EndDate <= through);
        var count = await expiring.CountAsync(cancellationToken);
        var items = await expiring.OrderBy(policy => policy.EndDate)
            .ThenBy(policy => policy.Id)
            .Skip(query.PageIndex * query.PageSize)
            .Take(query.PageSize)
            .Select(policy => new { Policy = policy, SiteName = policy.Site.Name.Value })
            .ToListAsync(cancellationToken);
        return new PagedResult<ExpiringInsurancePolicyResponse>(
            items.Select(item => new ExpiringInsurancePolicyResponse(
                item.SiteName, InsuranceReadModels.Policy(item.Policy, today))).ToList(),
            count,
            count);
    }

    private DateOnly Today => InsuranceReadModels.Today(clock.GetUtcNow());

    private async Task<IQueryable<SiteInsuranceRequest>> ClientRequestsAsync(
        Guid siteId,
        CancellationToken cancellationToken)
    {
        var userId = access.UserId;
        await access.RequireSiteAsync(siteId, InsuranceSiteAccess.PrimaryClient, cancellationToken);
        return store.Requests.AsNoTracking().Include(request => request.ResultPolicy)
            .Where(request => request.SiteId == siteId && request.SubmittedByUserId == userId
                && request.Site.PrimaryClientUserId == userId);
    }
}
