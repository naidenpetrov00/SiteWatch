using System.Text.Json.Serialization;
using Application.SeedWork.Interfaces;
using Application.SeedWork.Security;
using Domain.Entities;
using Domain.SeedWork.Enums;
using FluentValidation;
using MediatR;

namespace Application.Offers.Commands;

/// <summary>Supplies a manually priced activity or product for one Offer.</summary>
public sealed record OfferManualItemInput(
    string? Kind,
    string? Name,
    [property: JsonNumberHandling(JsonNumberHandling.AllowReadingFromString)] decimal Quantity,
    string? Unit,
    [property: JsonNumberHandling(JsonNumberHandling.AllowReadingFromString)] decimal? UnitPrice)
{
    public OfferManualItemKind GetKind() => Kind switch
    {
        "activity" => OfferManualItemKind.Activity,
        "product" => OfferManualItemKind.Product,
        _ => throw new ArgumentException("Kind must be activity or product.", nameof(Kind))
    };
}

[Authorize(Roles = UserRoles.Administrator)]
public sealed record AddOfferManualItemCommand(Guid SiteId, Guid OfferId, OfferManualItemInput Item)
    : IRequest<OfferManualItemDto>;

[Authorize(Roles = UserRoles.Administrator)]
public sealed record UpdateOfferManualItemCommand(
    Guid SiteId, Guid OfferId, Guid ItemId, OfferManualItemInput Item) : IRequest;

[Authorize(Roles = UserRoles.Administrator)]
public sealed record RemoveOfferManualItemCommand(Guid SiteId, Guid OfferId, Guid ItemId) : IRequest;

public sealed class AddOfferManualItemHandler(IOfferService offerService)
    : IRequestHandler<AddOfferManualItemCommand, OfferManualItemDto>
{
    public Task<OfferManualItemDto> Handle(AddOfferManualItemCommand request, CancellationToken cancellationToken) =>
        offerService.AddManualItemAsync(request, cancellationToken);
}

public sealed class UpdateOfferManualItemHandler(IOfferService offerService)
    : IRequestHandler<UpdateOfferManualItemCommand>
{
    public Task Handle(UpdateOfferManualItemCommand request, CancellationToken cancellationToken) =>
        offerService.UpdateManualItemAsync(request, cancellationToken);
}

public sealed class RemoveOfferManualItemHandler(IOfferService offerService)
    : IRequestHandler<RemoveOfferManualItemCommand>
{
    public Task Handle(RemoveOfferManualItemCommand request, CancellationToken cancellationToken) =>
        offerService.RemoveManualItemAsync(request, cancellationToken);
}

public sealed class AddOfferManualItemValidator : AbstractValidator<AddOfferManualItemCommand>
{
    public AddOfferManualItemValidator()
    {
        RuleFor(command => command.Item).SetValidator(new OfferManualItemInputValidator());
    }
}

public sealed class UpdateOfferManualItemValidator : AbstractValidator<UpdateOfferManualItemCommand>
{
    public UpdateOfferManualItemValidator()
    {
        RuleFor(command => command.Item).SetValidator(new OfferManualItemInputValidator());
    }
}

public sealed class OfferManualItemInputValidator : AbstractValidator<OfferManualItemInput>
{
    public OfferManualItemInputValidator()
    {
        RuleFor(item => item.Kind).Must(kind => kind is "activity" or "product")
            .WithMessage("Kind must be activity or product.");
        RuleFor(item => item.Name).NotEmpty()
            .Must(name => name is null || name.Trim().Length <= OfferManualItem.MaxNameLength)
            .WithMessage($"Use at most {OfferManualItem.MaxNameLength} characters for the name.");
        RuleFor(item => item.Unit).NotEmpty()
            .Must(unit => unit is null || unit.Trim().Length <= OfferManualItem.MaxUnitLength)
            .WithMessage($"Use at most {OfferManualItem.MaxUnitLength} characters for the unit.");
        RuleFor(item => item).Custom((item, context) =>
        {
            if (item.UnitPrice is not { } unitPrice)
            {
                context.AddFailure(nameof(item.UnitPrice), "Enter a unit price in EUR.");
                return;
            }

            if (item.Kind is not ("activity" or "product"))
            {
                return;
            }

            try
            {
                _ = OfferManualItem.CalculateLineTotal(item.GetKind(), item.Quantity, unitPrice);
            }
            catch (ArgumentException exception) when (exception.ParamName == "quantity")
            {
                context.AddFailure(nameof(item.Quantity), "Enter a positive quantity within the supported range with at most four decimals.");
            }
            catch (ArgumentOutOfRangeException exception) when (exception.ParamName == "unitPrice")
            {
                context.AddFailure(nameof(item.UnitPrice), "Enter a non-negative unit price within the supported range with at most two decimals.");
            }
            catch (InvalidOperationException exception)
            {
                context.AddFailure(nameof(item.UnitPrice), exception.Message);
            }
        });
    }
}
