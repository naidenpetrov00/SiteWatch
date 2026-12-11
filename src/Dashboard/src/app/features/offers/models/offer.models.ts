import {
  RetailerPriceBasis,
  RetailerPriceObservation,
  RetailerPriceSource
} from '../../retailer-listings/models/retailer-listing.models';
import { RetailerPriceCollectionRunSummary } from '../../retailers/models/retailer-price-collection.models';

export type OfferStatus = 'Draft' | 'Finalized' | 'Archived';

export interface OfferSummary {
  exactAmount?: string | null;
  currencyCode?: string;
  isPartialAmount?: boolean;
  currentProposalId?: string | null;
  currentProposalStatus?: 'Draft' | 'Issued' | 'Accepted' | 'Rejected';
  hasOpenChangeRequest?: boolean;
  activeRevisionDraftId?: string | null;
  activeRevisionOfferId?: string | null;
  id: string;
  numberId: number;
  siteId: string;
  title: string | null;
  status: OfferStatus;
  created: string;
  lastModified: string;
}

export interface OfferDetails extends OfferSummary {
  revisionProposalId?: string | null;
  siteNumberId: number;
  siteName: string;
  siteAddress: string;
  notes: string | null;
  createdBy: string | null;
  lastModifiedBy: string | null;
  finalizedAt: string | null;
  finalizedBy: string | null;
  activities: readonly OfferActivity[];
  manualItems?: readonly OfferManualItem[];
}

export type OfferManualItemKind = 'activity' | 'product';

export interface OfferManualItem {
  id: string;
  kind: OfferManualItemKind;
  name: string;
  quantity: string;
  unit: string;
  unitPrice: string;
  lineTotal: string;
}

export interface OfferManualItemInput {
  kind: OfferManualItemKind;
  name: string;
  quantity: string;
  unit: string;
  unitPrice: string;
}

export type OfferActivityMeasurementUnit = 'piece' | 'cm' | 'm' | 'm2' | 'm3';
export type OfferProductQuantityBehavior = 'proportional' | 'fixed';
export type OfferActivityPricingMode = 'fixed' | 'per-measurement' | 'free';

export interface OfferActivity {
  id: string;
  sourceActivityId: string;
  activityNumberId: number;
  name: string;
  description: string | null;
  sortOrder: number;
  sections: readonly OfferActivitySection[];
}

export interface OfferActivitySection {
  id: string;
  sourceSectionId: string;
  name: string | null;
  basisQuantity: number;
  measurementUnit: OfferActivityMeasurementUnit;
  requestedMeasurement: number;
  pricingMode: OfferActivityPricingMode | null;
  priceAmount: number | null;
  priceTotal: number | null;
  sortOrder: number;
  productRequirements: readonly OfferProductRequirement[];
}

export interface OfferProductRequirement {
  id: string;
  sourceRequirementId: string;
  productTypeId: string;
  productTypeName: string;
  productTypeDescription?: string | null;
  categoryId: string;
  categoryName: string;
  configuredQuantity: number;
  isRequired: boolean;
  quantityBehavior: OfferProductQuantityBehavior;
  notes: string | null;
  sortOrder: number;
  calculatedQuantity: number;
  productLine: OfferProductLine | null;
}

export interface OfferProductLine {
  id: string;
  offerProductRequirementId: string;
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
}

export interface OfferProductCandidate {
  id: string;
  numberId: number;
  title: string;
  productTypeId: string;
  productTypeName: string;
  categoryId: string;
  categoryName: string;
  brand: string | null;
  model: string | null;
  packageQuantity: number | null;
  packageUnit: string | null;
}

export interface OfferActivityCatalogNode {
  id: string;
  kind: 'folder' | 'activity';
  parentFolderId: string | null;
  name: string;
  sortOrder: number;
  numberId: number | null;
  status: 'Active' | 'Archived' | null;
  isSelected: boolean;
}

export type OfferActivityCatalogTreeNode = OfferActivityCatalogNode & {
  children: OfferActivityCatalogTreeNode[];
};

export interface OfferActivityCandidateSection {
  id: string;
  name: string | null;
  basisQuantity: number;
  measurementUnit: OfferActivityMeasurementUnit;
  sortOrder: number;
}

export interface OfferActivityCandidate {
  id: string;
  numberId: number;
  name: string;
  description: string | null;
  sections: readonly OfferActivityCandidateSection[];
}

export interface OfferSectionMeasurementRequest {
  sectionId: string;
  requestedMeasurement: number;
}

export interface AddOfferActivityRequest {
  siteId: string;
  offerId: string;
  activityId: string;
  sectionMeasurements: readonly OfferSectionMeasurementRequest[];
}

export interface RemoveOfferActivityRequest {
  siteId: string;
  offerId: string;
  offerActivityId: string;
}

export interface UpdateOfferActivityMeasurementsRequest
  extends RemoveOfferActivityRequest {
  sectionMeasurements: readonly OfferSectionMeasurementRequest[];
}

export interface OfferSectionPricingRequest {
  sectionId: string;
  pricingMode: OfferActivityPricingMode | null;
  priceAmount: number | null;
}

export interface UpdateOfferActivitySectionPricingRequest
  extends RemoveOfferActivityRequest {
  sectionPricing: readonly OfferSectionPricingRequest[];
}

export interface OfferRequirementIdentity {
  siteId: string;
  offerId: string;
  offerRequirementId: string;
}

export interface SelectOfferRequirementProductRequest
  extends OfferRequirementIdentity {
  productId: string;
}

export interface OfferSiteIdentity {
  id: string;
  numberId: number;
  name: string;
  address: string;
}

export interface SiteOffersResponse {
  items: readonly OfferSummary[];
  filteredCount: number;
  totalCount: number;
}

export interface CreateOfferResponse {
  id: string;
}

export interface UpdateOfferMetadataRequest {
  siteId: string;
  offerId: string;
  title: string | null;
  notes: string | null;
}

export const OFFER_STATUS_OPTIONS = [
  { label: 'Draft', value: 'Draft' },
  { label: 'Finalized', value: 'Finalized' },
  { label: 'Archived', value: 'Archived' }
] as const;

export type OfferPriceBasis = RetailerPriceBasis;
export type OfferPriceSource = RetailerPriceSource;
export type OfferPriceObservation = RetailerPriceObservation;

export interface OfferSelectedPrice {
  retailerId: string;
  retailerListingId: string;
  retailerPriceObservationId: string;
  retailerDisplayName: string;
  productUrl: string | null;
  retailerProductCode: string | null;
  amount: number;
  exactAmount?: string | null;
  currencyCode: 'EUR';
  basis: OfferPriceBasis;
  observedAt: string;
  recordedAt: string;
  source: OfferPriceSource;
  sourceReference: string | null;
  recordedBy: string;
  selectedAt: string;
  selectedBy: string;
  hasNewerObservation: boolean;
}

export interface OfferPricingRetailer {
  retailerId: string;
  displayName: string;
  baseWebsiteUrl: string;
  isActive: boolean;
}

export interface OfferRetailerPriceCell {
  offerProductLineId: string;
  productId: string;
  retailerId: string;
  retailerListingId: string | null;
  retailerListingIsActive: boolean | null;
  productUrl: string | null;
  retailerProductCode: string | null;
  latestObservation: OfferPriceObservation | null;
  exactLatestAmount?: string | null;
  comparableRequiredTotal: number | null;
  comparableOptionalTotal: number | null;
  exactComparableRequiredTotal?: string | null;
  exactComparableOptionalTotal?: string | null;
  isCheapest: boolean;
}

export interface OfferPricingRequirement {
  id: string;
  offerActivityId: string;
  activityNumberId: number;
  activityName: string;
  activitySortOrder: number;
  offerActivitySectionId: string;
  sectionName: string | null;
  sectionSortOrder: number;
  basisQuantity: number;
  measurementUnit: OfferActivityMeasurementUnit;
  requestedMeasurement: number;
  configuredQuantity: number;
  isRequired: boolean;
  quantityBehavior: OfferProductQuantityBehavior;
  notes: string | null;
  sortOrder: number;
  calculatedQuantity: number;
}

export interface OfferPricingProductRow {
  exactSelectedLineTotal?: string | null;
  exactSelectedRequiredTotal?: string | null;
  exactSelectedOptionalTotal?: string | null;
  offerProductLineId: string;
  offerProductRequirementId: string;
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
  requirements: readonly OfferPricingRequirement[];
  selectedRequiredTotal: number | null;
  selectedOptionalTotal: number | null;
  selectedPrice: OfferSelectedPrice | null;
  retailerPrices: readonly OfferRetailerPriceCell[];
}

export interface OfferPricingMatrix {
  offerId: string;
  status: OfferStatus;
  currencyCode: 'EUR';
  requiredPricingComplete: boolean;
  optionalPricingComplete: boolean;
  requiredTotal: number | null;
  optionalTotal: number | null;
  exactRequiredTotal?: string | null;
  exactOptionalTotal?: string | null;
  commercialTotals: OfferCommercialTotals;
  retailers: readonly OfferPricingRetailer[];
  products: readonly OfferPricingProductRow[];
}

export interface OfferCommercialTotals {
  activityPricingComplete: boolean;
  productPricingComplete: boolean;
  activitySubtotalBeforeDiscount: number | null;
  activityDiscountPercentage: number;
  activityDiscountAmount: number | null;
  activityTotalAfterDiscount: number | null;
  productSubtotalBeforeDiscount: number | null;
  productDiscountPercentage: number;
  productDiscountAmount: number | null;
  productTotalAfterDiscount: number | null;
  combinedOfferTotal: number | null;
  exactTotals?: ExactCommercialTotals | null;
}

export interface ExactCommercialTotals {
  activitySubtotalBeforeDiscount: string | null;
  activityDiscountPercentage: string;
  activityDiscountAmount: string | null;
  activityTotalAfterDiscount: string | null;
  productSubtotalBeforeDiscount: string | null;
  productDiscountPercentage: string;
  productDiscountAmount: string | null;
  productTotalAfterDiscount: string | null;
  total: string | null;
}

export interface UpdateOfferDiscountsRequest {
  siteId: string;
  offerId: string;
  activityDiscountPercentage: number;
  productDiscountPercentage: number;
}

export interface OfferReadinessProduct {
  offerProductLineId: string;
  productNumberId: number;
  title: string;
}

export interface OfferReadinessActivitySection {
  offerActivitySectionId: string;
  activityNumberId: number;
  activityName: string;
  sectionName: string | null;
}

export interface OfferReadinessRequirement {
  offerProductRequirementId: string;
  activityNumberId: number;
  activityName: string;
  sectionName: string | null;
  productTypeName: string;
}

export interface InitialProposalFields {
  validUntil: string | null;
  publicNotes: string | null;
  paymentTerms: string | null;
}

export interface InitialProposalReview {
  version: string;
  readiness: OfferFinalizationReadiness;
  recipient: { userId: string; displayName: string; email: string; version: string } | null;
  blockingReasons: readonly string[];
}

export interface OfferFinalizationReadiness {
  reviewVersion?: string | null;
  offerId: string;
  status: OfferStatus;
  currencyCode: 'EUR';
  selectedActivityCount: number;
  activitySectionCount: number;
  activitySectionsWithPricing: number;
  activitySectionsMissingPricing: readonly OfferReadinessActivitySection[];
  activitySectionsWithInvalidPricing: readonly OfferReadinessActivitySection[];
  requiredProductCount: number;
  requiredProductRequirementsMissingSelections: readonly OfferReadinessRequirement[];
  optionalProductCount: number;
  optionalProductRequirementsMissingSelections: readonly OfferReadinessRequirement[];
  requiredProductsWithSelectedPrices: number;
  requiredProductsMissingSelectedPrices: readonly OfferReadinessProduct[];
  requiredProductsWithInvalidTotals: readonly OfferReadinessProduct[];
  optionalProductsMissingSelectedPrices: readonly OfferReadinessProduct[];
  optionalProductsWithInvalidTotals: readonly OfferReadinessProduct[];
  selectedRequiredTotal: number | null;
  selectedOptionalTotal: number | null;
  requiredPricingComplete: boolean;
  optionalPricingComplete: boolean;
  discountsValid: boolean;
  commercialTotals: OfferCommercialTotals;
  selectedPricesWithNewerObservations: readonly OfferReadinessProduct[];
  unfinishedOnlinePriceCollectionRunCount: number;
  canFinalize: boolean;
  blockingReasons: readonly string[];
  warnings: readonly string[];
}

export interface AddOfferPricingRetailerRequest {
  siteId: string;
  offerId: string;
  retailerId: string;
}

export interface RecordManualOfferPriceRequest {
  siteId: string;
  offerId: string;
  offerProductLineId: string;
  productId: string;
  retailerId: string;
  amount: number | string;
  basis: OfferPriceBasis;
  productUrl: string | null;
  retailerProductCode: string | null;
}

export interface SelectOfferProductPriceRequest {
  siteId: string;
  offerId: string;
  offerProductLineId: string;
  retailerId: string;
  observationId: string;
}

export interface OfferOnlinePriceCollectionRetailer {
  retailerId: string;
  displayName: string;
  isActive: boolean;
}

export interface OfferOnlinePriceCollectionExclusion {
  offerProductLineId: string;
  productId: string;
  productNumberId: number;
  productTitle: string;
  retailerId: string;
  retailerDisplayName: string;
  code:
    | 'missingListing'
    | 'missingProductUrl'
    | 'missingOnlinePriceBasis'
    | 'invalidOnlinePriceBasis'
    | 'retailerInactive'
    | 'listingInactive';
  message: string;
}

export interface OfferOnlinePriceCollectionCompanyOption {
  companyPersonId: string;
  companyDisplayName: string;
  retailers: readonly OfferOnlinePriceCollectionRetailer[];
  eligibleListingCount: number;
  exclusions: readonly OfferOnlinePriceCollectionExclusion[];
  hasActivePublishedProfile: boolean;
  unfinishedRun: RetailerPriceCollectionRunSummary | null;
  canStart: boolean;
  blockingCodes: readonly string[];
}

export interface OfferOnlinePriceCollectionOptions {
  offerId: string;
  companies: readonly OfferOnlinePriceCollectionCompanyOption[];
}

export interface OfferOnlinePriceCollectionStartOutcome {
  companyPersonId: string;
  companyDisplayName: string;
  status: 'accepted' | 'unavailable';
  code: 'accepted' | 'stateChanged';
  message: string;
  run: RetailerPriceCollectionRunSummary | null;
  exclusions: readonly OfferOnlinePriceCollectionExclusion[];
}

export interface OfferOnlinePriceCollectionStartResponse {
  offerId: string;
  outcomes: readonly OfferOnlinePriceCollectionStartOutcome[];
}

export interface StartOfferOnlinePriceCollectionRequest {
  siteId: string;
  offerId: string;
  companyPersonIds: readonly string[];
}
