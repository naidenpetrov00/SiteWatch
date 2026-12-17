export type ProposalStatus = "Issued" | "Accepted" | "Rejected";

export type ClientProposalSummary = {
  id: string;
  numberId: number;
  revisionNumber: number;
  status: ProposalStatus;
  validUntil: string | null;
  issuedAt: string;
  firstViewedAt: string | null;
  respondedAt: string | null;
  responseComment: string | null;
  total: number;
  exactTotal?: string | null;
  currentAgreedTotal?: string;
  currencyCode: string;
  siteName: string;
  excludesUnpricedOptionalItems: boolean;
  canRespond: boolean;
  hasOpenChangeRequest?: boolean;
  hasPendingSupplement?: boolean;
  supersededByRevisionNumber: number | null;
};

export type ProposalActivitySection = {
  id: string;
  sourceOfferActivitySectionId: string;
  name: string | null;
  basisQuantity: number;
  requestedMeasurement: number;
  measurementUnit: string;
  pricingMode: string;
  priceAmount: number | null;
  calculatedTotal: number;
  sortOrder: number;
};

export type ProposalActivity = {
  id: string;
  sourceOfferActivityId: string;
  activityNumberId: number;
  name: string;
  description: string | null;
  sortOrder: number;
  sections: readonly ProposalActivitySection[];
};

export type ProposalProduct = {
  id: string;
  sourceOfferProductLineId: string;
  productId: string;
  productNumberId: number;
  title: string;
  category: string;
  brand: string | null;
  model: string | null;
  packageQuantity: number | null;
  packageUnit: string | null;
  requiredQuantity: number;
  optionalQuantity: number;
  selectedRetailerId: string | null;
  selectedRetailerDisplayName: string | null;
  selectedPriceAmount: number | null;
  selectedPriceCurrencyCode: string | null;
  selectedPriceBasis: string | null;
  requiredTotal: number | null;
  optionalTotal: number | null;
  isOptionalPriceExcluded: boolean;
  sortOrder: number;
};

export type ProposalManualItem = {
  id: string;
  kind: "activity" | "product";
  name: string;
  quantity: string;
  unit: string;
  unitPrice: string;
  lineTotal: string;
};

export type ProposalBreakdownMaterial = {
  id: string;
  name: string;
  quantity: string;
  unit: string | null;
  packageQuantity: string | null;
  packageUnit: string | null;
  unitPrice: string | null;
  priceBasis: "item" | "package" | "unit" | null;
  total: string | null;
  retailerName: string | null;
  productUrl: string | null;
  isOptionalPriceExcluded: boolean;
};

export type ProposalBreakdownSection = {
  id: string;
  name: string;
  requestedMeasurement: string;
  measurementUnit: string;
  laborTotal: string;
  products: readonly ProposalBreakdownMaterial[];
};

export type ProposalBreakdown = {
  total: string;
  activities: readonly {
    id: string;
    name: string;
    description: string | null;
    total: string;
    sections: readonly ProposalBreakdownSection[];
  }[];
  standaloneMaterials: readonly ProposalBreakdownMaterial[];
};

export type ProposalChangeRequest = {
  id: string;
  revisionNumber: number;
  authorDisplayName: string;
  requestedAt: string;
  comment: string;
  status: "Open" | "Withdrawn" | "ResolvedByClarification" | "ResolvedByRevision" | "ClosedByRejection";
  clarification: string | null;
  issuedRevisionId: string | null;
};

export type SupplementDecision = "Approved" | "Declined";

type SupplementPosition = {
  id: string;
  kind: "Activity" | "Material";
  name: string;
  quantity: string;
  unit: string;
  section: string | null;
  packageSize: string | null;
  packageUnit: string | null;
};

export type ClientSupplement = {
  id: string;
  status: "Pending" | SupplementDecision | "Withdrawn";
  reason: string;
  priceDelta: string;
  workingDaysDelta: number | null;
  changes: readonly {
    action: "Add" | "Remove" | "CorrectQuantity" | "Reference";
    before: SupplementPosition | null;
    after: SupplementPosition | null;
  }[];
  totalAtSend: string;
  proposedTotal: string;
  sentAt: string;
  closedAt: string | null;
};

export type ClientAgreement = {
  totals: {
    originalAgreedTotal: string;
    currentAgreedTotal: string;
    approvedPriceDelta: string;
    workingDaysDelta: number;
  };
  supplements: readonly ClientSupplement[];
};

export type ClientProposalDetails = ClientProposalSummary & {
  canAccept?: boolean;
  canReject?: boolean;
  canRequestChanges?: boolean;
  canWithdrawRequest?: boolean;
  openChangeRequestId?: string | null;
  changeSummary?: string | null;
  changeRequests?: readonly ProposalChangeRequest[];
  agreement?: ClientAgreement;
  siteNumberId: number;
  siteAddress: string;
  recipientDisplayName: string;
  recipientEmail: string;
  publicNotes: string | null;
  paymentTerms: string | null;
  activitySubtotalBeforeDiscount: number;
  activityDiscountPercentage: number;
  activityDiscountAmount: number;
  activityTotalAfterDiscount: number;
  productSubtotalBeforeDiscount: number;
  productDiscountPercentage: number;
  productDiscountAmount: number;
  productTotalAfterDiscount: number;
  unpricedOptionalItemCount: number;
  hasPdf: boolean;
  breakdown?: ProposalBreakdown | null;
  activities: readonly ProposalActivity[];
  products: readonly ProposalProduct[];
  manualItems?: readonly ProposalManualItem[];
  exactTotals?: {
    activitySubtotalBeforeDiscount: string | null;
    activityDiscountPercentage: string;
    activityDiscountAmount: string | null;
    activityTotalAfterDiscount: string | null;
    productSubtotalBeforeDiscount: string | null;
    productDiscountPercentage: string;
    productDiscountAmount: string | null;
    productTotalAfterDiscount: string | null;
    total: string | null;
  } | null;
};

export type ProposalResponseDecision = "Accepted" | "Rejected";

export type ProposalPdfAccess = {
  url: string;
  fileName: string;
  contentType: string;
  expiresAt: string;
};
