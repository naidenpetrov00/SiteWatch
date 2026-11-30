using Application.SeedWork.Exceptions;
using Application.SeedWork.Interfaces;
using Application.SeedWork.Security;
using Ardalis.GuardClauses;
using Domain.Entities;
using Microsoft.EntityFrameworkCore;

namespace Application.Insurance;

internal enum InsuranceSiteAccess
{
    ReadPolicy,
    Manage,
    PrimaryClient
}

internal sealed class InsuranceAccess(IInsuranceStore store, IUser user, IIdentityService identityService)
{
    public string UserId => user.Id ?? throw new UnauthorizedAccessException();

    public async Task<Site> RequireSiteAsync(
        Guid siteId,
        InsuranceSiteAccess access,
        CancellationToken cancellationToken)
    {
        var userId = UserId;
        var isAdministrator = access != InsuranceSiteAccess.PrimaryClient
            && await identityService.IsInRoleAsync(userId, UserRoles.Administrator);
        var site = await store.Sites.AsNoTracking()
            .SingleOrDefaultAsync(item => item.Id == siteId, cancellationToken)
            ?? throw new NotFoundException(nameof(Site), siteId.ToString());

        var isPrimaryClient = site.PrimaryClientUserId == userId;
        var canManage = isAdministrator || site.ManagerId == userId;
        var allowed = access switch
        {
            InsuranceSiteAccess.ReadPolicy => isPrimaryClient || canManage,
            InsuranceSiteAccess.Manage => canManage,
            InsuranceSiteAccess.PrimaryClient => isPrimaryClient,
            _ => false
        };

        if (!allowed)
        {
            if (access == InsuranceSiteAccess.Manage && isPrimaryClient)
            {
                throw new ForbiddenAccessException();
            }

            throw new NotFoundException(nameof(Site), siteId.ToString());
        }

        return site;
    }

    public async Task<IQueryable<Guid>> GetDashboardSiteIdsAsync(CancellationToken cancellationToken)
    {
        var userId = UserId;
        if (await identityService.IsInRoleAsync(userId, UserRoles.Administrator))
        {
            return store.Sites.Select(site => site.Id);
        }

        var managedSites = store.Sites.Where(site => site.ManagerId == userId);
        if (!await managedSites.AnyAsync(cancellationToken))
        {
            throw new ForbiddenAccessException();
        }

        return managedSites.Select(site => site.Id);
    }
}
