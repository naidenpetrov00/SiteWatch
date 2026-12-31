using System.Text.Json.Serialization;
using Application.SeedWork.Interfaces;
using Application.SeedWork.Security;
using FluentValidation;
using MediatR;

namespace Application.Invoices.Commands;

[Authorize(Roles = UserRoles.Administrator)]
public sealed record UpdateInvoiceCommand : InvoiceDetailsCommand, IRequest
{
    public Guid InvoiceId { get; set; }
    public ReviewedInvoiceAmountsInput? ReviewedAmounts { get; init; }
}

/// <summary>Document amounts supplied when editing a reviewed invoice.</summary>
public sealed record ReviewedInvoiceAmountsInput(
    [property: JsonNumberHandling(JsonNumberHandling.AllowReadingFromString)] decimal? TotalValueExcludingVat,
    [property: JsonNumberHandling(JsonNumberHandling.AllowReadingFromString)] decimal? VatRate,
    [property: JsonNumberHandling(JsonNumberHandling.AllowReadingFromString)] decimal? Vat,
    [property: JsonNumberHandling(JsonNumberHandling.AllowReadingFromString)] decimal? TotalValueIncludingVat,
    bool ConfirmAmountMismatch);

public sealed class UpdateInvoiceValidator : InvoiceDetailsCommandValidator<UpdateInvoiceCommand>
{
    public UpdateInvoiceValidator() : base(validateAllocationTotal: false, allowZeroTotal: true)
    {
        RuleFor(command => command.InvoiceId).NotEmpty();
        RuleFor(command => command.ReviewedAmounts).ChildRules(amounts =>
        {
            amounts.RuleFor(value => value!.TotalValueExcludingVat).NotNull().GreaterThanOrEqualTo(0m).PrecisionScale(18, 2, true);
            amounts.RuleFor(value => value!.VatRate).InclusiveBetween(0m, 100m).PrecisionScale(5, 2, true);
            amounts.RuleFor(value => value!.Vat).NotNull().GreaterThanOrEqualTo(0m).PrecisionScale(18, 2, true);
            amounts.RuleFor(value => value!.TotalValueIncludingVat).NotNull().GreaterThan(0m).PrecisionScale(18, 2, true);
        });
    }
}

public sealed class UpdateInvoiceHandler(IInvoiceService invoiceService)
    : IRequestHandler<UpdateInvoiceCommand>
{
    public Task Handle(UpdateInvoiceCommand request, CancellationToken cancellationToken) =>
        invoiceService.UpdateAsync(request, cancellationToken);
}
