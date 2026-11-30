using Domain.SeedWork;
using Domain.SeedWork.Enums;

namespace Domain.Entities;

public sealed class SiteInsuranceRequest : BaseAuditableEntity
{
    public const int MaxNoteLength = 2000;

    private SiteInsuranceRequest()
    {
    }

    public SiteInsuranceRequest(
        Guid siteId,
        string siteAddress,
        string submittedByUserId,
        InsuranceCoverage coverage,
        string contactPhone,
        string? note,
        Guid? renewalOfPolicyId,
        DateTimeOffset submittedAt)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(siteAddress);
        ArgumentException.ThrowIfNullOrWhiteSpace(contactPhone);
        if (!Enum.IsDefined(coverage))
        {
            throw new ArgumentOutOfRangeException(nameof(coverage));
        }

        Id = Guid.NewGuid();
        SiteId = siteId;
        SiteAddress = siteAddress;
        SubmittedByUserId = submittedByUserId;
        Coverage = coverage;
        ContactPhone = contactPhone;
        Note = note;
        RenewalOfPolicyId = renewalOfPolicyId;
        Status = InsuranceRequestStatus.Submitted;
        Created = submittedAt;
        CreatedBy = submittedByUserId;
        LastModified = submittedAt;
        LastModifiedBy = submittedByUserId;
    }

    public Guid SiteId { get; private set; }
    public Site Site { get; private set; } = null!;
    public string SiteAddress { get; private set; } = null!;
    public string SubmittedByUserId { get; private set; } = null!;
    public InsuranceCoverage Coverage { get; private set; }
    public string ContactPhone { get; private set; } = null!;
    public string? Note { get; private set; }
    public Guid? RenewalOfPolicyId { get; private set; }
    public Guid? ResultPolicyId { get; private set; }
    public SiteInsurancePolicy? ResultPolicy { get; private set; }
    public InsuranceRequestStatus Status { get; private set; }
    public DateTimeOffset? TakenAt { get; private set; }
    public string? TakenByUserId { get; private set; }
    public DateTimeOffset? ClosedAt { get; private set; }
    public string? ClosedByUserId { get; private set; }
    public byte[] RowVersion { get; private set; } = [];

    public void Take(string actorId, DateTimeOffset now)
    {
        EnsureStatus(InsuranceRequestStatus.Submitted);
        Status = InsuranceRequestStatus.InProgress;
        TakenAt = now;
        TakenByUserId = actorId;
        LastModified = now;
        LastModifiedBy = actorId;
    }

    public void Close(SiteInsurancePolicy? policy, string actorId, DateTimeOffset now)
    {
        EnsureStatus(InsuranceRequestStatus.InProgress);
        if (policy is not null
            && (policy.SiteId != SiteId || policy.Id == RenewalOfPolicyId || policy.VoidedAt.HasValue))
        {
            throw new InvalidOperationException("The policy cannot be linked as the result of this request.");
        }

        ResultPolicy = policy;
        ResultPolicyId = policy?.Id;
        Status = policy is null ? InsuranceRequestStatus.ClosedWithoutPolicy : InsuranceRequestStatus.PolicyIssued;
        ClosedAt = now;
        ClosedByUserId = actorId;
        LastModified = now;
        LastModifiedBy = actorId;
    }

    private void EnsureStatus(InsuranceRequestStatus expected)
    {
        if (Status != expected)
        {
            throw new InvalidOperationException("The requested status transition is no longer available.");
        }
    }
}
