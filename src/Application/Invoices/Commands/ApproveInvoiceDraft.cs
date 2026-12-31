using System.Text.Json.Serialization;
using Application.SeedWork.Security;
using Domain.Entities;
using FluentValidation;
using MediatR;

namespace Application.Invoices.Commands;

/// <summary>Invoice values confirmed against the original document.</summary>
public sealed record ApproveInvoiceDraftRequest
{
    public Guid SupplierId { get; init; }
    public InvoiceApprovalParty Supplier { get; init; } = new(null, null, null, null);
    public InvoiceApprovalParty Recipient { get; init; } = new(null, null, null, null);
    public string? InvoiceNumber { get; init; }
    public DateTimeOffset? Date { get; init; }
    public DateTimeOffset? TaxEventDate { get; init; }
    public DateTimeOffset? PaymentTerm { get; init; }
    public string? Currency { get; init; }
    [JsonNumberHandling(JsonNumberHandling.AllowReadingFromString)]
    public decimal? TotalValueExcludingVat { get; init; }
    [JsonNumberHandling(JsonNumberHandling.AllowReadingFromString)]
    public decimal? VatRate { get; init; }
    [JsonNumberHandling(JsonNumberHandling.AllowReadingFromString)]
    public decimal? Vat { get; init; }
    [JsonNumberHandling(JsonNumberHandling.AllowReadingFromString)]
    public decimal? TotalValueIncludingVat { get; init; }
    public string? PaymentMethod { get; init; }
    public string? Iban { get; init; }
    public DateTimeOffset? PaymentDate { get; init; }
    public DateTimeOffset? PaymentTime { get; init; }
    public IReadOnlyList<InvoiceApprovalLine> Lines { get; init; } = [];
    public bool ConfirmAmountMismatch { get; init; }

    public InvoiceDraftData ToDraftData() => new(
        ToPartyData(Supplier), ToPartyData(Recipient), OptionalText(InvoiceNumber), Date, TaxEventDate,
        PaymentTerm, OptionalText(Currency)?.ToUpperInvariant(), TotalValueExcludingVat, VatRate, Vat,
        TotalValueIncludingVat, OptionalText(PaymentMethod), OptionalText(Iban),
        Lines.Select(line => new InvoiceDraftLineData(OptionalText(line.Code), OptionalText(line.Description),
            line.Quantity, OptionalText(line.Unit), line.UnitPrice, line.Discount, line.DiscountKind,
            line.Amount)).ToArray());

    private static InvoiceDraftPartyData ToPartyData(InvoiceApprovalParty party) =>
        new(OptionalText(party.Name), OptionalText(party.Address), OptionalText(party.Eik), OptionalText(party.VatNumber));

    private static string? OptionalText(string? value) =>
        string.IsNullOrWhiteSpace(value) ? null : value.Trim();
}

/// <summary>Party details printed on the invoice.</summary>
public sealed record InvoiceApprovalParty(string? Name, string? Address, string? Eik, string? VatNumber);

/// <summary>Confirmed values of a product line in document order.</summary>
public sealed record InvoiceApprovalLine(
    string? Code, string? Description, decimal? Quantity, string? Unit, decimal? UnitPrice,
    decimal? Discount, string? DiscountKind, decimal? Amount);

[Authorize(Roles = UserRoles.Administrator)]
public sealed record ApproveInvoiceDraftCommand(Guid InvoiceId, ApproveInvoiceDraftRequest Request)
    : IRequest<InvoiceDraftApprovalResult>;

public enum InvoiceDraftApprovalResult
{
    Approved,
    NotFound,
    Conflict
}

public interface IInvoiceDraftApprovalService
{
    Task<InvoiceDraftApprovalResult> ApproveAsync(ApproveInvoiceDraftCommand command, CancellationToken cancellationToken);
}

public sealed class ApproveInvoiceDraftHandler(IInvoiceDraftApprovalService invoices)
    : IRequestHandler<ApproveInvoiceDraftCommand, InvoiceDraftApprovalResult>
{
    public Task<InvoiceDraftApprovalResult> Handle(
        ApproveInvoiceDraftCommand request, CancellationToken cancellationToken) =>
        invoices.ApproveAsync(request, cancellationToken);
}

public sealed class ApproveInvoiceDraftValidator : AbstractValidator<ApproveInvoiceDraftCommand>
{
    public ApproveInvoiceDraftValidator()
    {
        RuleFor(command => command.Request).SetValidator(new ApprovalRequestValidator());
    }

    private sealed class ApprovalRequestValidator : AbstractValidator<ApproveInvoiceDraftRequest>
    {
        public ApprovalRequestValidator()
        {
            RuleFor(request => request.SupplierId).NotEmpty();
            RuleFor(request => request.Supplier).NotNull().SetValidator(new ApprovalPartyValidator());
            RuleFor(request => request.Supplier).ChildRules(party =>
            {
                party.RuleFor(value => value.Name).NotEmpty();
                party.RuleFor(value => value.Address).NotEmpty();
                party.RuleFor(value => value.Eik).NotEmpty();
            });
            RuleFor(request => request.Recipient).NotNull().SetValidator(new ApprovalPartyValidator());
            RuleFor(request => request.InvoiceNumber).NotEmpty().MaximumLength(100);
            RuleFor(request => request.Date).NotNull();
            RuleFor(request => request.PaymentTerm).NotNull();
            RuleFor(request => request.PaymentMethod).NotEmpty().MaximumLength(100);
            RuleFor(request => request.Currency).Matches("^[A-Za-z]{3}$")
                .When(request => !string.IsNullOrWhiteSpace(request.Currency));
            RuleFor(request => request.Iban).MaximumLength(34);
            RuleFor(request => request.TotalValueExcludingVat).NotNull().GreaterThanOrEqualTo(0m).PrecisionScale(18, 2, true);
            RuleFor(request => request.VatRate).InclusiveBetween(0m, 100m).PrecisionScale(5, 2, true);
            RuleFor(request => request.Vat).NotNull().GreaterThanOrEqualTo(0m).PrecisionScale(18, 2, true);
            RuleFor(request => request.TotalValueIncludingVat).NotNull().GreaterThan(0m).PrecisionScale(18, 2, true);
            RuleFor(request => request.Lines).NotNull();
            RuleForEach(request => request.Lines).NotNull().ChildRules(line =>
            {
                line.RuleFor(value => value.Code).MaximumLength(100);
                line.RuleFor(value => value.Description).MaximumLength(1000);
                line.RuleFor(value => value.Unit).MaximumLength(50);
                line.RuleFor(value => value.Quantity).PrecisionScale(18, 4, true);
                line.RuleFor(value => value.UnitPrice).PrecisionScale(18, 4, true);
                line.RuleFor(value => value.Discount).PrecisionScale(18, 4, true);
                line.RuleFor(value => value.Amount).PrecisionScale(18, 2, true);
                line.RuleFor(value => value.DiscountKind)
                    .Must((value, kind) => value.Discount.HasValue ? kind is "percent" or "amount" : kind is null)
                    .WithMessage("A discount requires an amount or percent type.");
                line.RuleFor(value => value.Discount).InclusiveBetween(0m, 100m)
                    .When(value => value.DiscountKind == "percent");
            });
        }
    }

    private sealed class ApprovalPartyValidator : AbstractValidator<InvoiceApprovalParty>
    {
        public ApprovalPartyValidator()
        {
            RuleFor(party => party.Name).MaximumLength(250);
            RuleFor(party => party.Address).MaximumLength(500);
            RuleFor(party => party.Eik).MaximumLength(13);
            RuleFor(party => party.VatNumber).MaximumLength(32);
        }
    }
}
