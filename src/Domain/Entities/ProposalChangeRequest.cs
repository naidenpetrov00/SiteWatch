using Domain.SeedWork;
using Domain.SeedWork.Enums;

namespace Domain.Entities;

public sealed class ProposalChangeRequest : BaseEntity
{
    private ProposalChangeRequest() { }

    public Guid ProposalId { get; private set; }
    public string AuthorUserId { get; private set; } = string.Empty;
    public string AuthorDisplayName { get; private set; } = string.Empty;
    public DateTimeOffset RequestedAt { get; private set; }
    public string Comment { get; private set; } = string.Empty;
    public ProposalChangeRequestStatus Status { get; private set; }
    public DateTimeOffset? ClosedAt { get; private set; }
    public string? ClosedByUserId { get; private set; }
    public string? Clarification { get; private set; }
    public Guid? IssuedRevisionId { get; private set; }

    public static ProposalChangeRequest Create(
        Proposal proposal, string authorUserId, string authorDisplayName, DateTimeOffset now, string comment)
    {
        ValidateComment(comment);
        if (proposal.Status != ProposalStatus.Issued || proposal.RecipientUserId != authorUserId)
        {
            throw new InvalidOperationException("Only the recipient of an issued Proposal can request changes.");
        }

        return new ProposalChangeRequest
        {
            Id = Guid.NewGuid(),
            ProposalId = proposal.Id,
            AuthorUserId = authorUserId,
            AuthorDisplayName = authorDisplayName,
            RequestedAt = now,
            Comment = comment,
            Status = ProposalChangeRequestStatus.Open
        };
    }

    public void Withdraw(string userId, DateTimeOffset now)
    {
        if (AuthorUserId != userId)
        {
            throw new InvalidOperationException("Only the request author can withdraw it.");
        }

        Close(ProposalChangeRequestStatus.Withdrawn, userId, now);
    }

    public void ResolveWithClarification(string userId, DateTimeOffset now, string clarification)
    {
        ValidateComment(clarification);
        Close(ProposalChangeRequestStatus.ResolvedByClarification, userId, now);
        Clarification = clarification;
    }

    public void ResolveWithRevision(string userId, DateTimeOffset now, Guid revisionId)
    {
        Close(ProposalChangeRequestStatus.ResolvedByRevision, userId, now);
        IssuedRevisionId = revisionId;
    }

    public void CloseByRejection(string userId, DateTimeOffset now) =>
        Close(ProposalChangeRequestStatus.ClosedByRejection, userId, now);

    private void Close(ProposalChangeRequestStatus status, string userId, DateTimeOffset now)
    {
        if (Status != ProposalChangeRequestStatus.Open)
        {
            throw new InvalidOperationException("The change request is already closed.");
        }

        Status = status;
        ClosedAt = now;
        ClosedByUserId = userId;
    }

    private static void ValidateComment(string comment)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(comment);
        if (comment.Length > Proposal.MaxResponseCommentLength)
        {
            throw new ArgumentOutOfRangeException(nameof(comment));
        }
    }
}
