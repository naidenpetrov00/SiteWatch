using Domain.Entities;

namespace Application.Insurance;

internal static class InsuranceReadModels
{
    private static readonly TimeZoneInfo Bulgaria = TimeZoneInfo.FindSystemTimeZoneById("Europe/Sofia");

    public static DateOnly Today(DateTimeOffset now) =>
        DateOnly.FromDateTime(TimeZoneInfo.ConvertTime(now, Bulgaria).DateTime);

    public static InsurancePolicyResponse Policy(SiteInsurancePolicy policy, DateOnly today) => new(
        policy.Id,
        policy.SiteId,
        policy.Insurer,
        policy.PolicyNumber,
        policy.Coverage,
        policy.CoverageDescription,
        policy.StartDate,
        policy.EndDate,
        policy.ClaimsPhone,
        State(policy, today),
        policy.DocumentBlobId.HasValue,
        policy.VoidedAt);

    public static InsuranceRequestResponse Request(
        SiteInsuranceRequest request,
        SiteInsurancePolicy? resultPolicy,
        DateOnly today) => new(
        request.Id,
        request.SiteId,
        request.SiteAddress,
        request.Coverage,
        request.ContactPhone,
        request.Note,
        request.Status,
        request.RenewalOfPolicyId,
        request.ResultPolicyId,
        resultPolicy is null ? null : State(resultPolicy, today),
        request.Created,
        request.TakenAt,
        request.ClosedAt);

    public static DashboardInsuranceRequestResponse DashboardRequest(
        string siteName,
        SiteInsuranceRequest request,
        SiteInsurancePolicy? resultPolicy,
        DateOnly today) => new(
        siteName,
        request.SubmittedByUserId,
        request.TakenByUserId,
        request.ClosedByUserId,
        Request(request, resultPolicy, today));

    private static InsurancePolicyState State(SiteInsurancePolicy policy, DateOnly today)
    {
        if (policy.VoidedAt.HasValue)
        {
            return InsurancePolicyState.Voided;
        }

        if (policy.StartDate > today)
        {
            return InsurancePolicyState.Upcoming;
        }

        return policy.EndDate < today ? InsurancePolicyState.Expired : InsurancePolicyState.Current;
    }
}
