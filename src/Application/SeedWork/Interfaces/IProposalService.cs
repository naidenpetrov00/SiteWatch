using Application.Proposals;

namespace Application.SeedWork.Interfaces;

public interface IProposalService
{
    Task<Guid> CreateAsync(
        Guid siteId,
        Guid offerId,
        CancellationToken cancellationToken);

    Task<Guid> CreateAsync(CreateProposalCommand request, CancellationToken cancellationToken);

    Task UpdateMetadataAsync(
        UpdateProposalMetadataCommand request,
        CancellationToken cancellationToken);

    Task IssueAsync(IssueProposalCommand request, CancellationToken cancellationToken);

    Task<Guid> StartRevisionAsync(StartProposalRevisionCommand request, CancellationToken cancellationToken);
    Task LinkChangeRequestAsync(LinkProposalChangeRequestCommand request, CancellationToken cancellationToken);
    Task DiscardRevisionAsync(DiscardProposalRevisionCommand request, CancellationToken cancellationToken);
    Task<ProposalRevisionReviewDto> ReviewRevisionAsync(ProposalRevisionReviewQuery request, CancellationToken cancellationToken);
    Task<ProposalIssueReviewDto> ReviewIssueAsync(ProposalIssueReviewQuery request, CancellationToken cancellationToken);
    Task<ClientProposalDetailsDto> RequestChangesAsync(RequestProposalChangesCommand request, CancellationToken cancellationToken);
    Task<ClientProposalDetailsDto> WithdrawChangesAsync(WithdrawProposalChangesCommand request, CancellationToken cancellationToken);
    Task ClarifyChangesAsync(ClarifyProposalChangesCommand request, CancellationToken cancellationToken);

    Task<ProposalDetailsDto> GetByIdAsync(
        Guid siteId,
        Guid proposalId,
        CancellationToken cancellationToken);

    Task<IReadOnlyList<ProposalSummaryDto>> GetHistoryAsync(
        Guid siteId,
        Guid offerId,
        CancellationToken cancellationToken);

    Task<ProposalPdfInfoDto> GetPdfInfoAsync(
        Guid siteId,
        Guid proposalId,
        CancellationToken cancellationToken);

    Task<ProposalFileResponse> DownloadPdfAsync(
        Guid siteId,
        Guid proposalId,
        string userId,
        CancellationToken cancellationToken);

    Task<IReadOnlyList<ClientProposalSummaryDto>> GetClientListAsync(
        Guid siteId,
        CancellationToken cancellationToken);

    Task<ClientProposalDetailsDto> GetClientByIdAsync(
        Guid siteId,
        Guid proposalId,
        CancellationToken cancellationToken);

    Task<ClientProposalDetailsDto> RespondAsync(
        RespondToProposalCommand request,
        CancellationToken cancellationToken);

    Task<ProposalPdfInfoDto> GetClientPdfInfoAsync(
        Guid siteId,
        Guid proposalId,
        CancellationToken cancellationToken);

    Task<ProposalFileResponse> DownloadClientPdfAsync(
        Guid siteId,
        Guid proposalId,
        string ticketUserId,
        CancellationToken cancellationToken);
}
