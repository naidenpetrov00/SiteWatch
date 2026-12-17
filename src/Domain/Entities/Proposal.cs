using Domain.SeedWork;
using Domain.SeedWork.Enums;

namespace Domain.Entities;

public sealed class Proposal : BaseAuditableEntity, IHasNumberId, IAgregateRoot
{
    public const int MaxPublicNotesLength = 2000;
    public const int MaxPaymentTermsLength = 2000;
    public const int MaxResponseCommentLength = 2000;
    public const int MaxChangeSummaryLength = 500;
    public const string EuroCurrencyCode = "EUR";

    private readonly List<ProposalActivity> _activities = [];
    private readonly List<ProposalProductLine> _productLines = [];
    private readonly List<ProposalManualItem> _manualItems = [];

    private Proposal()
    {
    }

    public int NumberId { get; private set; }
    public int RevisionNumber { get; private set; }
    public Guid? PreviousProposalId { get; private set; }
    public Guid? ChangeRequestId { get; private set; }
    public string? ChangeSummary { get; private set; }
    public string? DiscardReason { get; private set; }
    public Guid SiteId { get; private set; }
    public Site Site { get; private set; } = null!;
    public Guid SourceOfferId { get; private set; }
    public Offer SourceOffer { get; private set; } = null!;
    public int SourceOfferNumberId { get; private set; }
    public DateTimeOffset? SourceOfferFinalizedAt { get; private set; }
    public int SiteNumberId { get; private set; }
    public string SiteName { get; private set; } = string.Empty;
    public string SiteAddress { get; private set; } = string.Empty;
    public string RecipientUserId { get; private set; } = string.Empty;
    public string RecipientDisplayName { get; private set; } = string.Empty;
    public string RecipientEmail { get; private set; } = string.Empty;
    public string CurrencyCode { get; private set; } = EuroCurrencyCode;
    public ProposalStatus Status { get; private set; }
    public DateOnly? ValidUntil { get; private set; }
    public string? PublicNotes { get; private set; }
    public string? PaymentTerms { get; private set; }
    public decimal ActivitySubtotalBeforeDiscount { get; private set; }
    public decimal ActivityDiscountPercentage { get; private set; }
    public decimal ActivityDiscountAmount { get; private set; }
    public decimal ActivityTotalAfterDiscount { get; private set; }
    public decimal ProductSubtotalBeforeDiscount { get; private set; }
    public decimal ProductDiscountPercentage { get; private set; }
    public decimal ProductDiscountAmount { get; private set; }
    public decimal ProductTotalAfterDiscount { get; private set; }
    public decimal Total { get; private set; }
    public int UnpricedOptionalItemCount { get; private set; }
    public bool ExcludesUnpricedOptionalItems => UnpricedOptionalItemCount > 0;
    public bool HasSavedBreakdown { get; private set; }
    public DateTimeOffset? IssuedAt { get; private set; }
    public string? IssuedBy { get; private set; }
    public DateTimeOffset? FirstViewedAt { get; private set; }
    public DateTimeOffset? RespondedAt { get; private set; }
    public string? RespondedByUserId { get; private set; }
    public string? ResponseComment { get; private set; }
    public ProposalDocument? Document { get; private set; }
    public byte[] RowVersion { get; private set; } = [];
    public IReadOnlyCollection<ProposalActivity> Activities => _activities;
    public IReadOnlyCollection<ProposalProductLine> ProductLines => _productLines;
    public IReadOnlyCollection<ProposalManualItem> ManualItems => _manualItems;

    public static Proposal Create(
        Offer sourceOffer,
        ApplicationUser recipient,
        int revisionNumber,
        int? proposalNumber = null)
    {
        ArgumentNullException.ThrowIfNull(sourceOffer);
        ArgumentNullException.ThrowIfNull(recipient);
        ArgumentOutOfRangeException.ThrowIfNegativeOrZero(revisionNumber);
        if (proposalNumber.HasValue)
        {
            ArgumentOutOfRangeException.ThrowIfNegativeOrZero(proposalNumber.Value);
        }

        if (sourceOffer.Status != OfferStatus.Finalized
            || !sourceOffer.FinalizedAt.HasValue)
        {
            throw new InvalidOperationException(
                "A Proposal can only be created from a finalized Offer.");
        }

        if (!sourceOffer.HasActivity)
        {
            throw new InvalidOperationException(
                "A Proposal requires at least one priced activity.");
        }

        ValidateDiscount(
            sourceOffer.ActivityDiscountPercentage,
            "activity discount");
        ValidateDiscount(
            sourceOffer.ProductDiscountPercentage,
            "product discount");

        var email = NormalizeRequired(recipient.Email, 256, "recipient email");
        var displayName = NormalizeRequired(
            recipient.UserName ?? recipient.Email ?? recipient.Id,
            450,
            "recipient display name");
        var proposal = new Proposal
        {
            Id = Guid.NewGuid(),
            NumberId = proposalNumber ?? 0,
            RevisionNumber = revisionNumber,
            Site = sourceOffer.Site,
            SiteId = sourceOffer.SiteId,
            SourceOffer = sourceOffer,
            SourceOfferId = sourceOffer.Id,
            SourceOfferNumberId = sourceOffer.NumberId,
            SourceOfferFinalizedAt = sourceOffer.FinalizedAt.Value,
            SiteNumberId = sourceOffer.Site.NumberId,
            SiteName = sourceOffer.Site.Name.Value,
            SiteAddress = sourceOffer.Site.Address.Value,
            RecipientUserId = NormalizeRequired(recipient.Id, 450, "recipient user ID"),
            RecipientDisplayName = displayName,
            RecipientEmail = email,
            Status = ProposalStatus.Draft,
            ActivityDiscountPercentage = sourceOffer.ActivityDiscountPercentage,
            ProductDiscountPercentage = sourceOffer.ProductDiscountPercentage
        };

        proposal.CopyCommercialSnapshot(sourceOffer);
        return proposal;
    }

    public static Proposal CreateRevision(Proposal previous, Guid id, int revisionNumber) => new()
    {
        Id = id,
        NumberId = previous.NumberId,
        RevisionNumber = revisionNumber,
        SiteId = previous.SiteId,
        SiteNumberId = previous.SiteNumberId,
        SiteName = previous.SiteName,
        SiteAddress = previous.SiteAddress,
        RecipientUserId = previous.RecipientUserId,
        RecipientDisplayName = previous.RecipientDisplayName,
        RecipientEmail = previous.RecipientEmail,
        ValidUntil = previous.ValidUntil,
        PublicNotes = previous.PublicNotes,
        PaymentTerms = previous.PaymentTerms,
        Status = ProposalStatus.Draft
    };

    public void AttachRevisionCopy(Proposal previous, Offer copy, Guid? requestId)
    {
        EnsureDraft();
        if (RevisionNumber <= 1 || PreviousProposalId.HasValue || previous.Id == Id
            || previous.NumberId != NumberId || previous.SiteId != SiteId
            || copy.SiteId != SiteId || copy.RevisionProposalId != Id
            || copy.Status != OfferStatus.Draft)
        {
            throw new InvalidOperationException("The working copy does not belong to this Proposal revision.");
        }

        PreviousProposalId = previous.Id;
        ChangeRequestId = requestId;
        SourceOffer = copy;
        SourceOfferId = copy.Id;
        SourceOfferNumberId = copy.NumberId;
        SourceOfferFinalizedAt = null;
        RecipientUserId = previous.RecipientUserId;
        RecipientDisplayName = previous.RecipientDisplayName;
        RecipientEmail = previous.RecipientEmail;
        _activities.Clear();
        _productLines.Clear();
        _manualItems.Clear();
        ActivityDiscountPercentage = copy.ActivityDiscountPercentage;
        ProductDiscountPercentage = copy.ProductDiscountPercentage;
        CalculateTotals();
    }

    public void LinkChangeRequest(Guid requestId)
    {
        EnsureDraft();
        if (!PreviousProposalId.HasValue)
        {
            throw new InvalidOperationException("Open the working copy before linking a change request.");
        }

        ChangeRequestId = requestId;
    }

    public void UpdateChangeSummary(string? summary)
    {
        EnsureDraft();
        if (RevisionNumber > 1)
        {
            ChangeSummary = NormalizeOptional(summary, MaxChangeSummaryLength, nameof(summary));
        }
    }

    public void SnapshotRevision(Offer copy)
    {
        EnsureDraft();
        if (!PreviousProposalId.HasValue || copy.Id != SourceOfferId
            || copy.RevisionProposalId != Id || copy.Status != OfferStatus.Finalized
            || !copy.FinalizedAt.HasValue)
        {
            throw new InvalidOperationException("Finalize the linked working copy before issuing this revision.");
        }

        SourceOfferFinalizedAt = copy.FinalizedAt;
        ActivityDiscountPercentage = copy.ActivityDiscountPercentage;
        ProductDiscountPercentage = copy.ProductDiscountPercentage;
        CopyCommercialSnapshot(copy);
    }

    public void DiscardRevision(string reason)
    {
        EnsureDraft();
        if (RevisionNumber <= 1)
        {
            throw new InvalidOperationException("Only a revision draft can be discarded.");
        }

        DiscardReason = reason;
        Status = ProposalStatus.Discarded;
    }

    private void CopyCommercialSnapshot(Offer sourceOffer)
    {
        foreach (var activity in sourceOffer.Activities
                     .OrderBy(item => item.SortOrder)
                     .ThenBy(item => item.Id))
        {
            _activities.Add(ProposalActivity.Create(this, activity));
        }

        var sourceSectionIds = _activities.SelectMany(activity => activity.Sections)
            .Select(section => section.SourceOfferActivitySectionId)
            .ToHashSet();
        var productSortOrder = 0;
        foreach (var line in sourceOffer.ProductLines
                     .OrderBy(item => item.ProposalSortOrder ?? int.MaxValue)
                     .ThenBy(item => item.ProductNumberId)
                     .ThenBy(item => item.Id))
        {
            var sourceSectionId = line.OfferProductRequirement?.OfferActivitySectionId;
            _productLines.Add(
                ProposalProductLine.Create(this, line,
                    sourceSectionId is Guid id && sourceSectionIds.Contains(id) ? id : null,
                    productSortOrder++));
        }

        foreach (var item in sourceOffer.ManualItems)
        {
            _manualItems.Add(ProposalManualItem.Create(this, item));
        }

        CalculateTotals();
    }

    public void CompleteProductBreakdown(
        IReadOnlyDictionary<Guid, (Guid? SourceOfferActivitySectionId, string? SelectedProductUrl)> references)
    {
        EnsureDraft();
        foreach (var line in _productLines)
        {
            if (references.TryGetValue(line.Id, out var reference))
            {
                line.CompleteBreakdownReference(reference.SourceOfferActivitySectionId, reference.SelectedProductUrl);
            }
        }
    }

    public void UpdateMetadata(
        DateOnly? validUntil,
        string? publicNotes,
        string? paymentTerms)
    {
        EnsureDraft();
        ValidUntil = validUntil;
        PublicNotes = NormalizeOptional(
            publicNotes,
            MaxPublicNotesLength,
            nameof(publicNotes));
        PaymentTerms = NormalizeOptional(
            paymentTerms,
            MaxPaymentTermsLength,
            nameof(paymentTerms));
    }

    public void EnsureCanIssue()
    {
        EnsureDraft();
        if (!SourceOfferFinalizedAt.HasValue
            || (RevisionNumber > 1 && (!PreviousProposalId.HasValue || string.IsNullOrWhiteSpace(ChangeSummary))))
        {
            throw new InvalidOperationException("Complete the revision review before issuing the Proposal.");
        }

        if (!ValidUntil.HasValue)
        {
            throw new InvalidOperationException(
                "Set a validity date before issuing the Proposal.");
        }

        if (string.IsNullOrWhiteSpace(RecipientUserId)
            || string.IsNullOrWhiteSpace(RecipientDisplayName)
            || string.IsNullOrWhiteSpace(RecipientEmail))
        {
            throw new InvalidOperationException(
                "The Proposal recipient snapshot is incomplete.");
        }

        if ((_activities.Count == 0 && !_manualItems.Any(item => item.Kind == OfferManualItemKind.Activity))
            || _activities.Any(activity => activity.Sections.Count == 0)
            || _activities.SelectMany(activity => activity.Sections).Any(section =>
                section.CalculatedTotal < 0m
                || (section.PricingMode != ActivityPricingMode.Free
                    && (!section.PriceAmount.HasValue || section.PriceAmount.Value <= 0m)))
            || _productLines.Any(line =>
                (line.RequiredQuantity > 0m && !line.RequiredTotal.HasValue)
                || (line.OptionalQuantity > 0m
                    && line.SelectedPriceAmount.HasValue
                    && !line.OptionalTotal.HasValue))
            || _manualItems.Any(item => !item.HasValidPricing()))
        {
            throw new InvalidOperationException(
                "The Proposal commercial snapshot is incomplete.");
        }
    }

    public void Issue(
        DateTimeOffset issuedAt,
        string issuedBy,
        ProposalDocument document)
    {
        EnsureCanIssue();
        ArgumentException.ThrowIfNullOrWhiteSpace(issuedBy);
        ArgumentNullException.ThrowIfNull(document);
        if (issuedAt.Offset != TimeSpan.Zero)
        {
            throw new ArgumentException("Issue time must be UTC.", nameof(issuedAt));
        }

        if (document.ProposalId != Id)
        {
            throw new InvalidOperationException(
                "The Proposal document belongs to another Proposal.");
        }

        Document = document;
        HasSavedBreakdown = true;
        Status = ProposalStatus.Issued;
        IssuedAt = issuedAt;
        IssuedBy = issuedBy;
    }

    public bool RecordFirstView(DateTimeOffset viewedAt)
    {
        EnsureClientVisible();
        EnsureUtc(viewedAt, nameof(viewedAt));
        if (!IssuedAt.HasValue || viewedAt < IssuedAt.Value)
        {
            throw new ArgumentOutOfRangeException(
                nameof(viewedAt),
                "The first-view time cannot precede issuance.");
        }
        if (FirstViewedAt.HasValue)
        {
            return false;
        }

        FirstViewedAt = viewedAt;
        return true;
    }

    public void Respond(
        ProposalStatus decision,
        DateTimeOffset respondedAt,
        string actingUserId,
        string? comment)
    {
        if (Status != ProposalStatus.Issued)
        {
            throw new InvalidOperationException(
                "Only an issued Proposal can be accepted or rejected.");
        }

        if (decision is not ProposalStatus.Accepted and not ProposalStatus.Rejected)
        {
            throw new ArgumentOutOfRangeException(
                nameof(decision),
                decision,
                "The response must be Accepted or Rejected.");
        }

        EnsureUtc(respondedAt, nameof(respondedAt));
        if (!IssuedAt.HasValue || respondedAt < IssuedAt.Value)
        {
            throw new ArgumentOutOfRangeException(
                nameof(respondedAt),
                "The response time cannot precede issuance.");
        }
        var normalizedUserId = NormalizeRequired(
            actingUserId,
            450,
            "responding user ID");
        if (!string.Equals(
                normalizedUserId,
                RecipientUserId,
                StringComparison.Ordinal))
        {
            throw new InvalidOperationException(
                "Only the snapshotted Proposal recipient can respond.");
        }

        Status = decision;
        RespondedAt = respondedAt;
        RespondedByUserId = normalizedUserId;
        if (comment?.Length > MaxResponseCommentLength)
        {
            throw new ArgumentOutOfRangeException(nameof(comment));
        }

        ResponseComment = string.IsNullOrWhiteSpace(comment) ? null : comment;
    }

    public bool IsClientVisible() =>
        Status is ProposalStatus.Issued
            or ProposalStatus.Accepted
            or ProposalStatus.Rejected;

    private void CalculateTotals()
    {
        try
        {
            ActivitySubtotalBeforeDiscount = _activities
                .SelectMany(activity => activity.Sections)
                .Sum(section => section.CalculatedTotal);
            ProductSubtotalBeforeDiscount = _productLines.Sum(line =>
                (line.RequiredTotal ?? 0m) + (line.OptionalTotal ?? 0m));
            ActivitySubtotalBeforeDiscount += _manualItems
                .Where(item => item.Kind == OfferManualItemKind.Activity)
                .Sum(item => item.LineTotal);
            ProductSubtotalBeforeDiscount += _manualItems
                .Where(item => item.Kind == OfferManualItemKind.Product)
                .Sum(item => item.LineTotal);
            UnpricedOptionalItemCount = _productLines.Count(line =>
                line.IsOptionalPriceExcluded);
            ActivityDiscountAmount = CalculateDiscount(
                ActivitySubtotalBeforeDiscount,
                ActivityDiscountPercentage);
            ProductDiscountAmount = CalculateDiscount(
                ProductSubtotalBeforeDiscount,
                ProductDiscountPercentage);
            ActivityTotalAfterDiscount = ActivitySubtotalBeforeDiscount
                - ActivityDiscountAmount;
            ProductTotalAfterDiscount = ProductSubtotalBeforeDiscount
                - ProductDiscountAmount;
            Total = ActivityTotalAfterDiscount + ProductTotalAfterDiscount;
            if (_manualItems.Count > 0
                && (ActivitySubtotalBeforeDiscount > OfferManualItem.MaximumAmount
                    || ProductSubtotalBeforeDiscount > OfferManualItem.MaximumAmount
                    || Total > OfferManualItem.MaximumAmount))
            {
                throw new InvalidOperationException("The Proposal totals exceed the supported EUR range.");
            }
        }
        catch (OverflowException exception)
        {
            throw new InvalidOperationException(
                "The Proposal totals exceed the supported EUR range.",
                exception);
        }
    }

    private void EnsureDraft()
    {
        if (Status != ProposalStatus.Draft)
        {
            throw new InvalidOperationException("Non-draft Proposals are immutable.");
        }
    }

    private void EnsureClientVisible()
    {
        if (!IsClientVisible())
        {
            throw new InvalidOperationException(
                "Only an issued Proposal can be viewed by its recipient.");
        }
    }

    private static void EnsureUtc(DateTimeOffset value, string parameterName)
    {
        if (value.Offset != TimeSpan.Zero)
        {
            throw new ArgumentException(
                "Proposal interaction time must be UTC.",
                parameterName);
        }
    }

    private static decimal CalculateDiscount(decimal subtotal, decimal percentage) =>
        decimal.Round(
            subtotal * (percentage / 100m),
            2,
            MidpointRounding.AwayFromZero);

    private static void ValidateDiscount(decimal value, string description)
    {
        if (value is < 0m or > 100m || decimal.Round(value, 2) != value)
        {
            throw new InvalidOperationException(
                $"The Offer {description} is not valid for a Proposal.");
        }
    }

    private static string NormalizeRequired(
        string? value,
        int maxLength,
        string description)
    {
        if (string.IsNullOrWhiteSpace(value))
        {
            throw new InvalidOperationException(
                $"A Proposal requires a valid {description}.");
        }

        var normalized = value.Trim();
        if (normalized.Length > maxLength)
        {
            throw new InvalidOperationException(
                $"The Proposal {description} is too long.");
        }

        return normalized;
    }

    private static string? NormalizeOptional(
        string? value,
        int maxLength,
        string parameterName)
    {
        if (string.IsNullOrWhiteSpace(value))
        {
            return null;
        }

        var normalized = value.Trim();
        if (normalized.Length > maxLength)
        {
            throw new ArgumentOutOfRangeException(
                parameterName,
                normalized.Length,
                $"The value must be at most {maxLength} characters.");
        }

        return normalized;
    }
}
