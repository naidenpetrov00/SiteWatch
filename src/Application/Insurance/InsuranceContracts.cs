using Domain.SeedWork.Enums;

namespace Application.Insurance;

/// <summary>Policy details transcribed from an issued insurance policy.</summary>
public sealed record InsurancePolicyInput
{
    public required string Insurer { get; init; }
    public required string PolicyNumber { get; init; }
    public required InsuranceCoverage Coverage { get; init; }
    public string? CoverageDescription { get; init; }
    public required DateOnly StartDate { get; init; }
    public required DateOnly EndDate { get; init; }
    public string? ClaimsPhone { get; init; }
}

/// <summary>Coverage and contact details confirmed by the site's primary client.</summary>
public sealed record SubmitInsuranceRequestInput
{
    public required InsuranceCoverage Coverage { get; init; }
    public required string ContactPhone { get; init; }
    public string? Note { get; init; }
    public Guid? RenewalOfPolicyId { get; init; }
}

/// <summary>A request transition, with an existing or new policy when a policy was issued.</summary>
public sealed record ChangeInsuranceRequestStatusInput
{
    public required InsuranceRequestStatus Status { get; init; }
    public Guid? PolicyId { get; init; }
    public InsurancePolicyInput? Policy { get; init; }
}

public enum InsurancePolicyState
{
    Upcoming,
    Current,
    Expired,
    Voided
}

/// <summary>An issued policy in a site's insurance register.</summary>
public sealed record InsurancePolicyResponse(
    Guid Id,
    Guid SiteId,
    string Insurer,
    string PolicyNumber,
    InsuranceCoverage Coverage,
    string? CoverageDescription,
    DateOnly StartDate,
    DateOnly EndDate,
    string? ClaimsPhone,
    InsurancePolicyState State,
    bool HasDocument,
    DateTimeOffset? VoidedAt);

/// <summary>A new insurance or renewal request with the address and contact details at submission.</summary>
public sealed record InsuranceRequestResponse(
    Guid Id,
    Guid SiteId,
    string SiteAddress,
    InsuranceCoverage Coverage,
    string ContactPhone,
    string? Note,
    InsuranceRequestStatus Status,
    Guid? RenewalOfPolicyId,
    Guid? ResultPolicyId,
    InsurancePolicyState? ResultPolicyState,
    DateTimeOffset SubmittedAt,
    DateTimeOffset? TakenAt,
    DateTimeOffset? ClosedAt);

/// <summary>A request with the actors who submitted, took and closed it.</summary>
public sealed record DashboardInsuranceRequestResponse(
    string SiteName,
    string SubmittedByUserId,
    string? TakenByUserId,
    string? ClosedByUserId,
    InsuranceRequestResponse Request);

/// <summary>A site where the current user can manage insurance.</summary>
public sealed record DashboardInsuranceSiteResponse(Guid Id, int NumberId, string Name, string Address);

/// <summary>An expiring policy and the name of its site.</summary>
public sealed record ExpiringInsurancePolicyResponse(string SiteName, InsurancePolicyResponse Policy);
