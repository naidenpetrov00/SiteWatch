using Application.Offers.Pricing;
using Application.SeedWork.Interfaces;
using Application.SeedWork.Security;
using Domain.Entities;
using Domain.SeedWork.Enums;
using FluentValidation;
using MediatR;

namespace Application.Proposals;

/// <summary>Starts or resumes the revision draft based on an issued Proposal.</summary>
[Authorize(Roles = UserRoles.Administrator)]
public sealed record StartProposalRevisionCommand(Guid SiteId, Guid ProposalId, Guid? ChangeRequestId)
    : IRequest<Guid>;

/// <summary>Links a revision draft to the current open change request.</summary>
[Authorize(Roles = UserRoles.Administrator)]
public sealed record LinkProposalChangeRequestCommand(Guid SiteId, Guid ProposalId, Guid ChangeRequestId)
    : IRequest;

/// <summary>Discards an unpublished revision draft.</summary>
[Authorize(Roles = UserRoles.Administrator)]
public sealed record DiscardProposalRevisionCommand(Guid SiteId, Guid ProposalId) : IRequest;

/// <summary>Loads the revision, terms and request state to confirm before issue.</summary>
[Authorize(Roles = UserRoles.Administrator)]
public sealed record ProposalRevisionReviewQuery(Guid SiteId, Guid ProposalId)
    : IRequest<ProposalRevisionReviewDto>;

/// <summary>Reads the saved proposal and all conditions that will be verified when issuing it.</summary>
[Authorize(Roles = UserRoles.Administrator)]
public sealed record ProposalIssueReviewQuery(Guid SiteId, Guid ProposalId) : IRequest<ProposalIssueReviewDto>;

/// <summary>The saved values and current issuing conditions for a proposal draft.</summary>
public sealed record ProposalIssueReviewDto(string Version, DateOnly? MinimumValidUntil,
    ProposalIssueFields Fields, string RecipientUserId, string RecipientDisplayName, string RecipientEmail, string? Total,
    bool IsPartial, IReadOnlyList<string> BlockingReasons, IReadOnlyList<string> Warnings,
    ProposalRevisionReviewDto? Revision);

/// <summary>Submits the recipient's requested changes for an issued revision.</summary>
[Authorize]
public sealed record RequestProposalChangesCommand(Guid SiteId, Guid ProposalId, string Comment)
    : IRequest<ClientProposalDetailsDto>;

/// <summary>Withdraws an open request submitted by the current recipient.</summary>
[Authorize]
public sealed record WithdrawProposalChangesCommand(Guid SiteId, Guid ProposalId, Guid RequestId)
    : IRequest<ClientProposalDetailsDto>;

/// <summary>Closes an open change request with a clarification visible to the recipient.</summary>
[Authorize(Roles = UserRoles.Administrator)]
public sealed record ClarifyProposalChangesCommand(Guid SiteId, Guid ProposalId, Guid RequestId, string Comment)
    : IRequest;

/// <summary>Describes a request and its recorded resolution for an issued revision.</summary>
public sealed record ProposalChangeRequestDto(
    Guid Id, Guid ProposalId, int RevisionNumber, string AuthorDisplayName, DateTimeOffset RequestedAt,
    string Comment, string Status, DateTimeOffset? ClosedAt, string? Clarification, Guid? IssuedRevisionId)
{
    public static ProposalChangeRequestDto From(ProposalChangeRequest request, int revisionNumber) => new(
        request.Id, request.ProposalId, revisionNumber, request.AuthorDisplayName, request.RequestedAt,
        request.Comment, request.Status.ToString(), request.ClosedAt, request.Clarification, request.IssuedRevisionId);
}

/// <summary>Represents the persisted data reviewed by the administrator before publishing a revision.</summary>
public sealed record ProposalRevisionReviewDto(
    string Version, int BaseRevisionNumber, string BaseStatus, DateOnly? ValidUntil,
    string? PublicNotes, string? PaymentTerms, string? ChangeSummary,
    ExactCommercialTotalsDto CommercialTotals, IReadOnlyList<string> BlockingReasons, IReadOnlyList<string> Warnings,
    ProposalChangeRequestDto? LinkedRequest, ProposalChangeRequestDto? LatestRequest)
{
    public ProposalRevisionDifferenceDto? Difference { get; init; }
    public IReadOnlyList<string> CommercialBlockingReasons { get; init; } = [];
}

/// <summary>Shows a changed, added, or removed commercial position.</summary>
public sealed record ProposalPositionChangeDto(string Kind, string PositionType, Guid? CurrentId,
    string? PreviousName, string? CurrentName, string? PreviousTotal, string? CurrentTotal);

/// <summary>Compares saved commercial positions and totals with the base issued revision.</summary>
public sealed record ProposalRevisionDifferenceDto(
    string? ExactTotal, string? ExactDelta, bool IsPartial, IReadOnlyList<ProposalPositionChangeDto> Positions);

public static class ProposalActions
{
    private static readonly TimeZoneInfo Sofia = TimeZoneInfo.FindSystemTimeZoneById("Europe/Sofia");

    public static DateOnly Today(DateTimeOffset now) =>
        DateOnly.FromDateTime(TimeZoneInfo.ConvertTime(now, Sofia).DateTime);

    public static bool IsValid(Proposal proposal, DateOnly today) =>
        proposal.ValidUntil is { } validUntil && validUntil >= today;

    public static bool CanAccept(Proposal proposal, int? supersededBy, bool hasOpenRequest, DateOnly today) =>
        proposal.Status == ProposalStatus.Issued && !supersededBy.HasValue
        && !hasOpenRequest && IsValid(proposal, today);
}

public sealed class RequestProposalChangesValidator : AbstractValidator<RequestProposalChangesCommand>
{
    public RequestProposalChangesValidator() => RuleFor(command => command.Comment)
        .NotEmpty().MaximumLength(Proposal.MaxResponseCommentLength);
}

public sealed class ClarifyProposalChangesValidator : AbstractValidator<ClarifyProposalChangesCommand>
{
    public ClarifyProposalChangesValidator() => RuleFor(command => command.Comment)
        .NotEmpty().MaximumLength(Proposal.MaxResponseCommentLength);
}

public sealed class ProposalRevisionWorkflowHandler(IProposalService proposals) :
    IRequestHandler<StartProposalRevisionCommand, Guid>,
    IRequestHandler<LinkProposalChangeRequestCommand>,
    IRequestHandler<DiscardProposalRevisionCommand>,
    IRequestHandler<ProposalRevisionReviewQuery, ProposalRevisionReviewDto>,
    IRequestHandler<ProposalIssueReviewQuery, ProposalIssueReviewDto>,
    IRequestHandler<RequestProposalChangesCommand, ClientProposalDetailsDto>,
    IRequestHandler<WithdrawProposalChangesCommand, ClientProposalDetailsDto>,
    IRequestHandler<ClarifyProposalChangesCommand>
{
    public Task<Guid> Handle(StartProposalRevisionCommand request, CancellationToken token) =>
        proposals.StartRevisionAsync(request, token);

    public Task Handle(LinkProposalChangeRequestCommand request, CancellationToken token) =>
        proposals.LinkChangeRequestAsync(request, token);

    public Task Handle(DiscardProposalRevisionCommand request, CancellationToken token) =>
        proposals.DiscardRevisionAsync(request, token);

    public Task<ProposalRevisionReviewDto> Handle(ProposalRevisionReviewQuery request, CancellationToken token) =>
        proposals.ReviewRevisionAsync(request, token);

    public Task<ProposalIssueReviewDto> Handle(ProposalIssueReviewQuery request, CancellationToken token) =>
        proposals.ReviewIssueAsync(request, token);

    public Task<ClientProposalDetailsDto> Handle(RequestProposalChangesCommand request, CancellationToken token) =>
        proposals.RequestChangesAsync(request, token);

    public Task<ClientProposalDetailsDto> Handle(WithdrawProposalChangesCommand request, CancellationToken token) =>
        proposals.WithdrawChangesAsync(request, token);

    public Task Handle(ClarifyProposalChangesCommand request, CancellationToken token) =>
        proposals.ClarifyChangesAsync(request, token);
}
