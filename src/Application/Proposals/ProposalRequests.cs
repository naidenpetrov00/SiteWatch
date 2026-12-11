using System.Text.Json.Serialization;
using Application.SeedWork.Interfaces;
using Domain.Entities;
using Application.SeedWork.Security;
using FluentValidation;
using MediatR;

namespace Application.Proposals;

/// <summary>Creates the initial draft Proposal from a finalized Offer.</summary>
[Authorize(Roles = UserRoles.Administrator)]
public sealed record CreateProposalCommand(Guid SiteId, Guid OfferId, string? RecipientVersion = null,
    InitialProposalFields? Fields = null) : IRequest<Guid>;

/// <summary>Contains the client-facing fields entered before creating an initial Proposal.</summary>
public sealed record InitialProposalFields(DateOnly? ValidUntil, string? PublicNotes, string? PaymentTerms)
{
    public IEnumerable<string> GetBlockingReasons()
    {
        if (!ValidUntil.HasValue) yield return "Set a validity date.";
        if (PublicNotes?.Length > Proposal.MaxPublicNotesLength) yield return "Public notes must be at most 2,000 characters.";
        if (PaymentTerms?.Length > Proposal.MaxPaymentTermsLength) yield return "Payment terms must be at most 2,000 characters.";
    }
}

/// <summary>Identifies the primary client recipient displayed for confirmation.</summary>
public sealed record ProposalRecipientReview(string UserId, string DisplayName, string Email, string Version)
{
    public static ProposalRecipientReview? From(ApplicationUser? user)
    {
        if (user is null) return null;
        var id = user.Id.Trim();
        var email = user.Email?.Trim();
        var name = (user.UserName ?? user.Email ?? user.Id).Trim();
        if (string.IsNullOrEmpty(email) || email.Length > 256 || id.Length is 0 or > 450
            || name.Length is 0 or > 450)
        {
            return null;
        }

        return new(id, name, email, WorkPlans.PurchaseComparison.Fingerprint(new { id, name, email }));
    }
}

/// <summary>Updates the only editable metadata on a draft Proposal.</summary>
[Authorize(Roles = UserRoles.Administrator)]
public sealed record UpdateProposalMetadataCommand(
    Guid SiteId,
    Guid ProposalId,
    DateOnly? ValidUntil,
    string? PublicNotes,
    string? PaymentTerms,
    string? ChangeSummary = null) : IRequest;

/// <summary>Issues a draft Proposal and creates its immutable PDF.</summary>
[Authorize(Roles = UserRoles.Administrator)]
public sealed record IssueProposalCommand(Guid SiteId, Guid ProposalId, string? ReviewVersion = null,
    ProposalIssueFields? Fields = null) : IRequest;

/// <summary>Replaces all editable review fields when issuing a proposal.</summary>
public sealed record ProposalIssueFields(
    [property: JsonRequired] DateOnly? ValidUntil,
    [property: JsonRequired] string? PublicNotes,
    [property: JsonRequired] string? PaymentTerms,
    [property: JsonRequired] string? ChangeSummary);

/// <summary>Loads a Proposal snapshot for Dashboard administration.</summary>
[Authorize(Roles = UserRoles.Administrator)]
public sealed record ProposalByIdQuery(Guid SiteId, Guid ProposalId)
    : IRequest<ProposalDetailsDto>;

/// <summary>Loads Proposal revision history for one source Offer.</summary>
[Authorize(Roles = UserRoles.Administrator)]
public sealed record ProposalHistoryQuery(Guid SiteId, Guid OfferId)
    : IRequest<IReadOnlyList<ProposalSummaryDto>>;

/// <summary>Loads issued Proposal PDF metadata before granting temporary access.</summary>
[Authorize(Roles = UserRoles.Administrator)]
public sealed record ProposalPdfInfoQuery(Guid SiteId, Guid ProposalId)
    : IRequest<ProposalPdfInfoDto>;

public sealed record ProposalPdfDownloadQuery(
    Guid SiteId,
    Guid ProposalId,
    string UserId) : IRequest<ProposalFileResponse>;

/// <summary>Lists client-visible Proposal revisions addressed to the current user.</summary>
[Authorize]
public sealed record ClientProposalListQuery(Guid SiteId)
    : IRequest<IReadOnlyList<ClientProposalSummaryDto>>;

/// <summary>Loads a client Proposal snapshot and records its first recipient view.</summary>
[Authorize]
public sealed record ClientProposalByIdQuery(Guid SiteId, Guid ProposalId)
    : IRequest<ClientProposalDetailsDto>;

/// <summary>Accepts or rejects the latest issued Proposal revision for an Offer.</summary>
[Authorize]
public sealed record RespondToProposalCommand(
    Guid SiteId,
    Guid ProposalId,
    string Decision,
    string? Comment) : IRequest<ClientProposalDetailsDto>;

/// <summary>Loads recipient PDF metadata before creating temporary access.</summary>
[Authorize]
public sealed record ClientProposalPdfInfoQuery(Guid SiteId, Guid ProposalId)
    : IRequest<ProposalPdfInfoDto>;

/// <summary>Downloads a Proposal PDF for its authenticated recipient.</summary>
[Authorize]
public sealed record ClientProposalPdfDownloadQuery(
    Guid SiteId,
    Guid ProposalId,
    string TicketUserId) : IRequest<ProposalFileResponse>;

public sealed class CreateProposalValidator : AbstractValidator<CreateProposalCommand>
{
    public CreateProposalValidator()
    {
        RuleFor(command => command.SiteId).NotEmpty();
        RuleFor(command => command.OfferId).NotEmpty();
    }
}

public sealed class UpdateProposalMetadataValidator
    : AbstractValidator<UpdateProposalMetadataCommand>
{
    public UpdateProposalMetadataValidator()
    {
        RuleFor(command => command.SiteId).NotEmpty();
        RuleFor(command => command.ProposalId).NotEmpty();
        RuleFor(command => command.PublicNotes)
            .MaximumLength(Domain.Entities.Proposal.MaxPublicNotesLength);
        RuleFor(command => command.ChangeSummary)
            .MaximumLength(Domain.Entities.Proposal.MaxChangeSummaryLength);
        RuleFor(command => command.PaymentTerms)
            .MaximumLength(Domain.Entities.Proposal.MaxPaymentTermsLength);
    }
}

public sealed class IssueProposalValidator : AbstractValidator<IssueProposalCommand>
{
    public IssueProposalValidator()
    {
        RuleFor(command => command.SiteId).NotEmpty();
        RuleFor(command => command.ProposalId).NotEmpty();
        RuleFor(command => command.ReviewVersion).NotEmpty().When(command => command.Fields is not null);
    }
}

public sealed class RespondToProposalValidator
    : AbstractValidator<RespondToProposalCommand>
{
    public RespondToProposalValidator()
    {
        RuleFor(command => command.SiteId).NotEmpty();
        RuleFor(command => command.ProposalId).NotEmpty();
        RuleFor(command => command.Decision)
            .Must(decision => string.Equals(decision, "Accepted", StringComparison.Ordinal)
                || string.Equals(decision, "Rejected", StringComparison.Ordinal))
            .WithMessage("Decision must be Accepted or Rejected.");
        RuleFor(command => command.Comment)
            .MaximumLength(Domain.Entities.Proposal.MaxResponseCommentLength);
    }
}

public sealed class ProposalRequestHandler(IProposalService proposalService) :
    IRequestHandler<CreateProposalCommand, Guid>,
    IRequestHandler<UpdateProposalMetadataCommand>,
    IRequestHandler<IssueProposalCommand>,
    IRequestHandler<ProposalByIdQuery, ProposalDetailsDto>,
    IRequestHandler<ProposalHistoryQuery, IReadOnlyList<ProposalSummaryDto>>,
    IRequestHandler<ProposalPdfInfoQuery, ProposalPdfInfoDto>,
    IRequestHandler<ProposalPdfDownloadQuery, ProposalFileResponse>,
    IRequestHandler<ClientProposalListQuery, IReadOnlyList<ClientProposalSummaryDto>>,
    IRequestHandler<ClientProposalByIdQuery, ClientProposalDetailsDto>,
    IRequestHandler<RespondToProposalCommand, ClientProposalDetailsDto>,
    IRequestHandler<ClientProposalPdfInfoQuery, ProposalPdfInfoDto>,
    IRequestHandler<ClientProposalPdfDownloadQuery, ProposalFileResponse>
{
    public Task<Guid> Handle(
        CreateProposalCommand request,
        CancellationToken cancellationToken) =>
        proposalService.CreateAsync(request, cancellationToken);

    public Task Handle(
        UpdateProposalMetadataCommand request,
        CancellationToken cancellationToken) =>
        proposalService.UpdateMetadataAsync(request, cancellationToken);

    public Task Handle(
        IssueProposalCommand request,
        CancellationToken cancellationToken) =>
        proposalService.IssueAsync(request, cancellationToken);

    public Task<ProposalDetailsDto> Handle(
        ProposalByIdQuery request,
        CancellationToken cancellationToken) =>
        proposalService.GetByIdAsync(request.SiteId, request.ProposalId, cancellationToken);

    public Task<IReadOnlyList<ProposalSummaryDto>> Handle(
        ProposalHistoryQuery request,
        CancellationToken cancellationToken) =>
        proposalService.GetHistoryAsync(request.SiteId, request.OfferId, cancellationToken);

    public Task<ProposalPdfInfoDto> Handle(
        ProposalPdfInfoQuery request,
        CancellationToken cancellationToken) =>
        proposalService.GetPdfInfoAsync(request.SiteId, request.ProposalId, cancellationToken);

    public Task<ProposalFileResponse> Handle(
        ProposalPdfDownloadQuery request,
        CancellationToken cancellationToken) =>
        proposalService.DownloadPdfAsync(
            request.SiteId,
            request.ProposalId,
            request.UserId,
            cancellationToken);

    public Task<IReadOnlyList<ClientProposalSummaryDto>> Handle(
        ClientProposalListQuery request,
        CancellationToken cancellationToken) =>
        proposalService.GetClientListAsync(request.SiteId, cancellationToken);

    public Task<ClientProposalDetailsDto> Handle(
        ClientProposalByIdQuery request,
        CancellationToken cancellationToken) =>
        proposalService.GetClientByIdAsync(
            request.SiteId,
            request.ProposalId,
            cancellationToken);

    public Task<ClientProposalDetailsDto> Handle(
        RespondToProposalCommand request,
        CancellationToken cancellationToken) =>
        proposalService.RespondAsync(request, cancellationToken);

    public Task<ProposalPdfInfoDto> Handle(
        ClientProposalPdfInfoQuery request,
        CancellationToken cancellationToken) =>
        proposalService.GetClientPdfInfoAsync(
            request.SiteId,
            request.ProposalId,
            cancellationToken);

    public Task<ProposalFileResponse> Handle(
        ClientProposalPdfDownloadQuery request,
        CancellationToken cancellationToken) =>
        proposalService.DownloadClientPdfAsync(
            request.SiteId,
            request.ProposalId,
            request.TicketUserId,
            cancellationToken);
}
