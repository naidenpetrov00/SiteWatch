import type { ExactCommercialTotals, OfferManualItem, OfferPriceBasis } from '../../offers/models/offer.models';

export type ProposalStatus = 'Draft' | 'Issued' | 'Accepted' | 'Rejected' | 'Discarded';

export interface ProposalSummary {
  id: string;
  numberId: number;
  revisionNumber: number;
  siteId: string;
  sourceOfferId: string;
  sourceOfferNumberId: number;
  recipientDisplayName: string;
  recipientEmail: string;
  status: ProposalStatus;
  validUntil: string | null;
  created: string;
  issuedAt: string | null;
  firstViewedAt: string | null;
  respondedAt: string | null;
  responseComment: string | null;
  total: number;
  exactTotal?: string | null;
  currencyCode: 'EUR';
  excludesUnpricedOptionalItems: boolean;
  unpricedOptionalItemCount: number;
  canRespond: boolean;
  hasOpenChangeRequest?: boolean;
  hasPdf?: boolean;
  supersededByRevisionNumber: number | null;
}

export interface ProposalActivitySection {
  exactPriceAmount?: string | null;
  exactCalculatedTotal?: string | null;
  id: string;
  sourceOfferActivitySectionId: string;
  name: string | null;
  basisQuantity: number;
  measurementUnit: string;
  requestedMeasurement: number;
  pricingMode: string;
  priceAmount: number | null;
  calculatedTotal: number;
  sortOrder: number;
}

export interface ProposalActivity {
  id: string;
  sourceOfferActivityId: string;
  activityNumberId: number;
  name: string;
  description: string | null;
  sortOrder: number;
  sections: readonly ProposalActivitySection[];
}

export interface ProposalProductLine {
  exactSelectedPriceAmount?: string | null;
  exactRequiredTotal?: string | null;
  exactOptionalTotal?: string | null;
  id: string;
  sourceOfferProductLineId: string;
  productId: string;
  productNumberId: number;
  title: string;
  productTypeId: string;
  productTypeName: string;
  categoryId: string;
  categoryName: string;
  brand: string | null;
  model: string | null;
  packageQuantity: number | null;
  packageUnit: string | null;
  requiredQuantity: number;
  optionalQuantity: number;
  selectedRetailerId: string | null;
  selectedRetailerDisplayName: string | null;
  selectedPriceAmount: number | null;
  selectedPriceCurrencyCode: 'EUR' | null;
  selectedPriceBasis: string | null;
  requiredTotal: number | null;
  optionalTotal: number | null;
  isOptionalPriceExcluded: boolean;
  sortOrder: number;
}

export interface ProposalPositionChange {
  kind: 'Added' | 'Changed' | 'Removed';
  positionType: string;
  currentId: string | null;
  previousName: string | null;
  currentName: string | null;
  previousTotal: string | null;
  currentTotal: string | null;
}

export interface ProposalRevisionDifference {
  exactTotal: string | null;
  exactDelta: string | null;
  isPartial: boolean;
  positions: readonly ProposalPositionChange[];
}

export interface ProposalBreakdown {
  total: string;
  activities: readonly ProposalBreakdownActivity[];
  standaloneMaterials: readonly ProposalBreakdownMaterial[];
}

export interface ProposalBreakdownActivity {
  id: string;
  name: string;
  description: string | null;
  total: string;
  sections: readonly ProposalBreakdownSection[];
}

export interface ProposalBreakdownSection {
  id: string;
  name: string;
  requestedMeasurement: string;
  measurementUnit: string;
  laborTotal: string;
  products: readonly ProposalBreakdownMaterial[];
}

export interface ProposalBreakdownMaterial {
  id: string;
  name: string;
  quantity: string;
  unit: string | null;
  packageQuantity: string | null;
  packageUnit: string | null;
  unitPrice: string | null;
  priceBasis: OfferPriceBasis | 'unit' | null;
  total: string | null;
  retailerName: string | null;
  productUrl: string | null;
  isOptionalPriceExcluded: boolean;
}

export interface ProposalDetails extends ProposalSummary {
  breakdown?: ProposalBreakdown | null;
  initialReviewVersion?: string | null;
  difference?: ProposalRevisionDifference | null;
  siteNumberId: number;
  siteName: string;
  siteAddress: string;
  sourceOfferFinalizedAt: string | null;
  baseProposalId: string | null;
  baseRevisionNumber: number | null;
  workingOfferId: string | null;
  historyOfferId: string | null;
  activeRevisionDraftId: string | null;
  canStartRevision: boolean;
  changeSummary: string | null;
  discardReason: string | null;
  openChangeRequest: ProposalChangeRequest | null;
  linkedChangeRequest: ProposalChangeRequest | null;
  changeRequests: readonly ProposalChangeRequest[];
  recipientUserId: string;
  publicNotes: string | null;
  paymentTerms: string | null;
  lastModified: string;
  issuedBy: string | null;
  respondedByUserId: string | null;
  activitySubtotalBeforeDiscount: number;
  activityDiscountPercentage: number;
  activityDiscountAmount: number;
  activityTotalAfterDiscount: number;
  productSubtotalBeforeDiscount: number;
  productDiscountPercentage: number;
  productDiscountAmount: number;
  productTotalAfterDiscount: number;
  hasPdf: boolean;
  activities: readonly ProposalActivity[];
  products: readonly ProposalProductLine[];
  manualItems?: readonly OfferManualItem[];
  exactTotals?: ExactCommercialTotals | null;
}

export interface CreateProposalResponse {
  id: string;
}

export interface UpdateProposalMetadataRequest {
  siteId: string;
  proposalId: string;
  validUntil: string | null;
  publicNotes: string | null;
  paymentTerms: string | null;
  changeSummary?: string | null;
}

export interface ProposalPdfAccess {
  url: string;
  fileName: string;
  contentType: string;
  expiresAt: string;
}


export interface ProposalChangeRequest {
  id: string;
  proposalId: string;
  revisionNumber: number;
  authorDisplayName: string;
  requestedAt: string;
  comment: string;
  status: 'Open' | 'Withdrawn' | 'ResolvedByClarification' | 'ResolvedByRevision' | 'ClosedByRejection';
  closedAt: string | null;
  clarification: string | null;
  issuedRevisionId: string | null;
}

export interface ProposalRevisionReview {
  difference?: ProposalRevisionDifference | null;
  version: string;
  baseRevisionNumber: number;
  baseStatus: ProposalStatus;
  validUntil: string | null;
  publicNotes: string | null;
  paymentTerms: string | null;
  changeSummary: string | null;
  commercialTotals: ExactCommercialTotals;
  blockingReasons: readonly string[];
  warnings: readonly string[];
  linkedRequest: ProposalChangeRequest | null;
  latestRequest: ProposalChangeRequest | null;
}

export type ProposalIssueFields = Pick<UpdateProposalMetadataRequest, 'validUntil' | 'paymentTerms' | 'publicNotes'>
  & { changeSummary: string | null };

export interface ProposalIssueReview {
  version: string;
  minimumValidUntil: string | null;
  fields: ProposalIssueFields;
  recipientUserId: string;
  recipientDisplayName: string;
  recipientEmail: string;
  total: string | null;
  isPartial: boolean;
  blockingReasons: readonly string[];
  warnings: readonly string[];
  revision: ProposalRevisionReview | null;
}
