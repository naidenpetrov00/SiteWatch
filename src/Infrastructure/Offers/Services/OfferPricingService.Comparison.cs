using System.Data;
using Application.Offers;
using Application.Offers.Pricing;
using Application.WorkPlans;
using Domain.Entities;
using Domain.SeedWork.Enums;
using Microsoft.EntityFrameworkCore;

namespace Infrastructure.Offers.Services;

public sealed partial class OfferPricingService
{
    public async Task<DraftPricingReview> ReviewDraftPricesAsync(
        Guid siteId, Guid offerId, DraftPricingReviewRequest request, CancellationToken token)
    {
        await using var transaction = await dbContext.Database.BeginTransactionAsync(IsolationLevel.RepeatableRead, token);
        var review = await BuildDraftReviewAsync(siteId, offerId, request, token);
        await transaction.CommitAsync(token);
        return review;
    }

    public async Task ApplyDraftPricesAsync(
        Guid siteId, Guid offerId, ApplyDraftPricingRequest request, CancellationToken token)
    {
        if (request.Review is null || request.Review.ApplyLineIds is not { Count: > 0 })
        {
            throw DraftInvalid("Select the catalogue rows to apply.");
        }

        await ExecuteMutationAsync(async () =>
        {
            var review = await BuildDraftReviewAsync(siteId, offerId, request.Review, token);
            if (review.PreviewToken != request.PreviewToken)
            {
                throw new OfferConflictException("The draft quantities or prices changed. Run a new comparison.");
            }

            if (!review.CanApply)
            {
                throw DraftInvalid("Select only the reviewed price changes. A complete list must be applied in full.");
            }

            var offer = await LoadTrackedOfferAsync(siteId, offerId, token);
            EnsureDraft(offer);
            var selected = request.Review.ApplyLineIds.ToHashSet();
            var proposed = review.Rows.Where(row => selected.Contains(row.LineId)).ToList();
            var observationIds = proposed.Select(row => row.Proposed!.ObservationId).Distinct().ToList();
            var observations = await dbContext.RetailerPriceObservations.Include(price => price.RetailerListing)
                .Where(price => observationIds.Contains(price.Id)).ToDictionaryAsync(price => price.Id, token);
            var now = DateTimeOffset.UtcNow;
            var userId = GetUserId();

            foreach (var row in proposed)
            {
                var option = row.Proposed!;
                var line = GetLine(offer, row.LineId);
                if (!observations.TryGetValue(option.ObservationId, out var observation))
                {
                    throw new OfferConflictException("A proposed price changed. Run a new comparison.");
                }

                var previous = line.PriceSelection;
                offer.SelectProductPrice(line, GetComparison(offer, option.RetailerId),
                    observation.RetailerListing, observation, now, userId);
                if (previous is not null)
                {
                    dbContext.OfferProductPriceSelections.Remove(previous);
                }

                dbContext.OfferProductPriceSelections.Add(line.PriceSelection!);
            }

            SetOfferAudit(offer);
        }, "The draft changed. Run a new comparison.", token);
    }

    private async Task<DraftPricingReview> BuildDraftReviewAsync(
        Guid siteId, Guid offerId, DraftPricingReviewRequest request, CancellationToken token)
    {
        if (request.Method is not (PurchaseComparison.Manual or PurchaseComparison.Complete or PurchaseComparison.PerMaterial)
            || request.Choices is null || request.Choices.Any(choice => choice is null)
            || request.Choices.DistinctBy(choice => choice.LineId).Count() != request.Choices.Count
            || request.ApplyLineIds is null || request.ApplyLineIds.Distinct().Count() != request.ApplyLineIds.Count)
        {
            throw DraftInvalid("Select a supported method and one supplier per catalogue row.");
        }

        var (matrix, version) = await LoadPricingSnapshotAsync(siteId, offerId, token);
        if (matrix.Status != nameof(OfferStatus.Draft))
        {
            throw new OfferConflictException("Only a draft Offer can change its price selections.");
        }

        var productIds = matrix.Products.Select(row => row.ProductId).Distinct().ToList();
        var products = await dbContext.Products.AsNoTracking().Where(product => productIds.Contains(product.Id))
            .Select(product => new { product.Id, product.PackageQuantity, product.PackageUnit })
            .ToDictionaryAsync(product => product.Id, token);
        var compatibleLineIds = matrix.Products
            .Where(row => products.TryGetValue(row.ProductId, out var product) && product.PackageQuantity == row.PackageQuantity
                && product.PackageUnit?.ToCode() == row.PackageUnit)
            .Select(row => row.OfferProductLineId).ToHashSet();
        return DraftPricingComparisonBuilder.Build(matrix, request, compatibleLineIds, version);
    }

    private static FluentValidation.ValidationException DraftInvalid(string message) =>
        new([new FluentValidation.Results.ValidationFailure("review", message)]);
}
