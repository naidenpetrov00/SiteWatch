using System.Text.Json;
using Application.Offers.Pricing;
using Application.WorkPlans;
using Domain.Entities;

namespace Infrastructure.WorkPlans;

internal static class SupplementReadModel
{
    public static IEnumerable<ProposalSupplement> Approved(IEnumerable<ProposalSupplement> supplements) =>
        supplements.Where(item => item.Status == SupplementStatus.Approved).OrderBy(item => item.ApprovalNumber);

    public static IReadOnlyList<SupplementChange> Changes(ProposalSupplement item) =>
        JsonSerializer.Deserialize<SupplementChange[]>(item.ChangesJson)!;

    public static WorkPlanScope Scope(Proposal proposal, IReadOnlyList<ProposalSupplement> supplements) =>
        new(proposal, Approved(supplements).SelectMany(item => Changes(item).Select(change => (item.Id, change))));

    public static AgreementTotals Totals(decimal original, IEnumerable<ProposalSupplement> supplements)
    {
        var approved = Approved(supplements).ToList();
        var delta = approved.Sum(item => item.PriceDelta);
        return new AgreementTotals(Amount(original), Amount(original + delta), Amount(delta),
            approved.Sum(item => (long)(item.WorkingDaysDelta ?? 0)));
    }

    public static ClientAgreement Client(decimal original, IReadOnlyList<ProposalSupplement> supplements) =>
        new(Totals(original, supplements), supplements.Where(item => item.SentAt.HasValue)
            .OrderByDescending(item => item.SentAt).ThenByDescending(item => item.Id).Select(Details).ToList());

    public static SupplementDetails Details(ProposalSupplement item) =>
        new(item.Id, item.Status.ToString(), item.Reason, Amount(item.PriceDelta), item.WorkingDaysDelta,
            Changes(item), ExactCommercialTotalsDto.FormatAmount(item.TotalAtSend),
            ExactCommercialTotalsDto.FormatAmount(item.ProposedTotal), item.CreatedAt, item.SentAt, item.ClosedAt);

    public static string Amount(decimal amount) => ExactCommercialTotalsDto.FormatAmount(amount)!;
}
