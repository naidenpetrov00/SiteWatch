using Domain.SeedWork;
using Domain.SeedWork.Enums;

namespace Domain.Entities;

public sealed class SiteInsurancePolicy : BaseAuditableEntity
{
    public const int MaxInsurerLength = 200;
    public const int MaxPolicyNumberLength = 100;
    public const int MaxCoverageDescriptionLength = 2000;
    public const int MaxPhoneLength = 64;
    public const int MaxDocumentFileNameLength = 255;

    private SiteInsurancePolicy()
    {
    }

    public SiteInsurancePolicy(Guid siteId, string actorId, DateTimeOffset now)
    {
        Id = Guid.NewGuid();
        SiteId = siteId;
        Created = now;
        CreatedBy = actorId;
    }

    public Guid SiteId { get; private set; }
    public Site Site { get; private set; } = null!;
    public string Insurer { get; private set; } = null!;
    public string PolicyNumber { get; private set; } = null!;
    public InsuranceCoverage Coverage { get; private set; }
    public string? CoverageDescription { get; private set; }
    public DateOnly StartDate { get; private set; }
    public DateOnly EndDate { get; private set; }
    public string? ClaimsPhone { get; private set; }
    public Guid? DocumentBlobId { get; private set; }
    public string? DocumentFileName { get; private set; }
    public DateTimeOffset? VoidedAt { get; private set; }
    public string? VoidedByUserId { get; private set; }
    public byte[] RowVersion { get; private set; } = [];

    public void SetDetails(
        string insurer,
        string policyNumber,
        InsuranceCoverage coverage,
        string? coverageDescription,
        DateOnly startDate,
        DateOnly endDate,
        string? claimsPhone,
        string actorId,
        DateTimeOffset now)
    {
        EnsureNotVoided();
        ArgumentException.ThrowIfNullOrWhiteSpace(insurer);
        ArgumentException.ThrowIfNullOrWhiteSpace(policyNumber);
        if (!Enum.IsDefined(coverage) || endDate < startDate)
        {
            throw new ArgumentException("The policy coverage or date range is invalid.");
        }

        Insurer = insurer;
        PolicyNumber = policyNumber;
        Coverage = coverage;
        CoverageDescription = coverageDescription;
        StartDate = startDate;
        EndDate = endDate;
        ClaimsPhone = claimsPhone;
        RecordChange(actorId, now);
    }

    public void SetDocument(Guid blobId, string fileName, string actorId, DateTimeOffset now)
    {
        EnsureNotVoided();
        DocumentBlobId = blobId;
        DocumentFileName = fileName;
        RecordChange(actorId, now);
    }

    public void Void(string actorId, DateTimeOffset now)
    {
        EnsureNotVoided();
        VoidedAt = now;
        VoidedByUserId = actorId;
        RecordChange(actorId, now);
    }

    private void RecordChange(string actorId, DateTimeOffset now)
    {
        LastModified = now;
        LastModifiedBy = actorId;
    }

    private void EnsureNotVoided()
    {
        if (VoidedAt.HasValue)
        {
            throw new InvalidOperationException("The policy has been voided.");
        }
    }
}
