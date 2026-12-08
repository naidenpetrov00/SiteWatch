namespace Domain.Entities;

public enum SupplementStatus
{
    Draft,
    Pending,
    Approved,
    Declined,
    Withdrawn
}

public sealed class ProposalSupplement
{
    private ProposalSupplement()
    {
    }

    public Guid Id { get; private set; }
    public Guid ProposalId { get; private set; }
    public Guid Version { get; private set; }
    public SupplementStatus Status { get; private set; }
    public string Reason { get; private set; } = string.Empty;
    public decimal PriceDelta { get; private set; }
    public int? WorkingDaysDelta { get; private set; }
    public string ChangesJson { get; private set; } = string.Empty;
    public decimal? TotalAtSend { get; private set; }
    public decimal? ProposedTotal { get; private set; }
    public string CreatedBy { get; private set; } = string.Empty;
    public DateTimeOffset CreatedAt { get; private set; }
    public string UpdatedBy { get; private set; } = string.Empty;
    public DateTimeOffset UpdatedAt { get; private set; }
    public string? SentBy { get; private set; }
    public DateTimeOffset? SentAt { get; private set; }
    public string? ClosedBy { get; private set; }
    public DateTimeOffset? ClosedAt { get; private set; }
    public int? ApprovalNumber { get; private set; }
    public string? ReleasedPurchaseListsJson { get; private set; }

    public static ProposalSupplement Create(Guid proposalId, string author, DateTimeOffset now) =>
        new() { Id = Guid.NewGuid(), ProposalId = proposalId, CreatedBy = author, CreatedAt = now };

    public void SaveDraft(string reason, decimal priceDelta, int? workingDaysDelta, string changesJson,
        string author, DateTimeOffset now)
    {
        RequireStatus(SupplementStatus.Draft);
        Reason = reason;
        PriceDelta = priceDelta;
        WorkingDaysDelta = workingDaysDelta;
        ChangesJson = changesJson;
        Version = Guid.NewGuid();
        UpdatedBy = author;
        UpdatedAt = now;
    }

    public void Send(decimal currentTotal, string author, DateTimeOffset now)
    {
        RequireStatus(SupplementStatus.Draft);
        TotalAtSend = currentTotal;
        ProposedTotal = currentTotal + PriceDelta;
        SentBy = author;
        SentAt = now;
        Status = SupplementStatus.Pending;
    }

    public void Close(SupplementStatus status, string author, DateTimeOffset now,
        int? approvalNumber = null, string? releasedPurchaseListsJson = null)
    {
        RequireStatus(SupplementStatus.Pending);
        if (status is not (SupplementStatus.Approved or SupplementStatus.Declined or SupplementStatus.Withdrawn))
        {
            throw new ArgumentOutOfRangeException(nameof(status));
        }

        ClosedBy = author;
        ClosedAt = now;
        ApprovalNumber = approvalNumber;
        ReleasedPurchaseListsJson = releasedPurchaseListsJson;
        Status = status;
    }

    private void RequireStatus(SupplementStatus expected)
    {
        if (Status != expected)
        {
            throw new InvalidOperationException($"The supplement must be {expected}.");
        }
    }
}
