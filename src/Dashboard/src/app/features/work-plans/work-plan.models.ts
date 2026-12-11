import { ComparisonMethod } from '../../shared/purchasing/comparison-methods';

export interface WorkPlanSummary {
  siteId: string;
  siteName: string;
  proposalId: string;
  number: number;
  revision: number;
  agreedTotal: string | null;
  currency: string;
  status: string;
  initialized: boolean;
  agreement: AgreementTotals | null;
}

export interface AgreementTotals {
  originalAgreedTotal: string;
  currentAgreedTotal: string;
  approvedPriceDelta: string;
  workingDaysDelta: number;
}

export interface WorkActivity {
  id: string;
  name: string;
  section: string | null;
  quantity: number;
  unit: string;
  percent: number;
  note: string | null;
  updatedAt: string | null;
  addedBySupplementId: string | null;
  removedBySupplementId: string | null;
  pendingRemoval: boolean;
}

export interface WorkProgressUpdate {
  expectedPercent: number;
  expectedNote: string | null;
  expectedUpdatedAt: string | null;
  percent: number;
  note: string;
}

export interface WorkMaterial {
  id: string;
  sourceIds: readonly string[];
  productId: string | null;
  name: string;
  quantity: number;
  packageSize: number | null;
  packageUnit: string | null;
  unit: string;
  requiredQuantity: number;
  comparableUnit: string;
  committedQuantity: number;
  requiresUnitReview: boolean;
  remainingQuantity: number;
  surplusQuantity: number;
  pendingRemoval: boolean;
}

export type PurchaseStatus = 'Planned' | 'Ordered' | 'Delivered';

export interface PurchaseRow {
  id: string;
  materialId: string;
  listId: string;
  retailerId: string;
  retailerName: string;
  unit: string;
  packageSize: number | null;
  packageUnit: string | null;
  wholeUnits: boolean;
  quantity: number;
  unitPrice: string;
  materialCost: string;
  verifiedQuantity: number;
  observationId: string | null;
  status: PurchaseStatus;
  orderedAt: string | null;
  deliveredAt: string | null;
  affectedBySupplementIds: readonly string[];
  pendingRemoval: boolean;
}

export interface PurchaseList {
  id: string;
  retailerId: string;
  retailerName: string;
  deliveryCost: string | null;
  createdAt: string;
  hasPlacedOrder: boolean;
  rows: readonly PurchaseRow[];
}

export interface WorkPlanDetails {
  summary: WorkPlanSummary;
  version: string;
  assigneeId: string | null;
  assigneeName: string | null;
  startedAt: string | null;
  canStart: boolean;
  canUpdateProgress: boolean;
  activities: readonly WorkActivity[];
  removedActivities: readonly WorkActivity[];
  materials: readonly WorkMaterial[] | null;
  lists: readonly PurchaseList[] | null;
  supplementTargets: readonly SupplementPosition[] | null;
  purchaseTotals: PurchaseProjection | null;
}

export interface PurchaseUnit {
  code: string;
  packageSize: number | null;
  packageUnit: string | null;
  whole: boolean;
}

export interface PurchaseChoice {
  materialId: string;
  retailerId: string;
  unit: PurchaseUnit;
}

export interface PurchaseEvidence extends PurchaseChoice {
  quotePrice: string | null;
  verifiedQuantity: number | null;
}

export interface PurchaseOption extends PurchaseChoice {
  retailerName: string;
  observationId: string | null;
  quantity: number;
  agreedQuantity: number;
  agreedUnit: string;
  unitPrice: string;
  materialCost: string;
  verifiedQuantity: number | null;
  availability: 'Available' | 'Availability Unconfirmed' | 'Insufficient Availability';
}

export interface PurchaseDelivery {
  retailerId: string;
  listId: string | null;
  amount: string | null;
}

export interface PurchasePreviewRequest {
  version: string;
  method: ComparisonMethod;
  choices: readonly PurchaseChoice[];
  evidence: readonly PurchaseEvidence[];
  delivery: readonly PurchaseDelivery[];
  applyMaterialIds: readonly string[];
  removeMaterialIds: readonly string[];
}

interface PurchaseReviewRow {
  materialId: string;
  options: readonly PurchaseOption[];
  proposed: PurchaseOption | null;
  current: PurchaseRow | null;
  action: 'Apply' | 'Remove' | 'Keep';
}

interface PurchaseCoverage {
  retailerId: string;
  retailerName: string;
  missingPrice: readonly string[];
  unconfirmedAvailability: readonly string[];
  insufficientAvailability: readonly string[];
}

interface PurchaseProjection {
  materialCost: string;
  knownDelivery: string;
  unknownDeliveryCount: number;
  upcomingOrders: number;
  knownUpcomingDelivery: string;
  unknownUpcomingDeliveryCount: number;
}

export interface PurchasePreview {
  previewToken: string;
  canConfirm: boolean;
  completeRetailerId: string | null;
  indicativeRetailerId: string | null;
  coverage: readonly PurchaseCoverage[];
  rows: readonly PurchaseReviewRow[];
  before: readonly PurchaseList[];
  after: readonly PurchaseList[];
  beforeTotals: PurchaseProjection;
  afterTotals: PurchaseProjection;
}

export type SupplementAction = 'Add' | 'Remove' | 'CorrectQuantity' | 'Reference';
export type SupplementKind = 'Activity' | 'Material';
export type SupplementStatus = 'Draft' | 'Pending' | 'Approved' | 'Declined' | 'Withdrawn';

export interface SupplementPosition {
  id: string;
  kind: SupplementKind;
  name: string;
  quantity: string;
  unit: string;
  section: string | null;
  materialId: string | null;
  productId: string | null;
  packageSize: string | null;
  packageUnit: string | null;
}

export interface SupplementChange {
  action: SupplementAction;
  before: SupplementPosition | null;
  after: SupplementPosition | null;
}

export interface SupplementDraftRequest {
  version: string | null;
  reason: string;
  priceDelta: string;
  workingDaysDelta: number | null;
  changes: readonly {
    action: SupplementAction;
    kind: SupplementKind;
    targetId: string | null;
    name: string | null;
    quantity: string | null;
    unit: string | null;
    productId: string | null;
  }[];
}

export interface SupplementDetails {
  id: string;
  status: SupplementStatus;
  reason: string;
  priceDelta: string;
  workingDaysDelta: number | null;
  changes: readonly SupplementChange[];
  totalAtSend: string | null;
  proposedTotal: string | null;
  createdAt: string;
  sentAt: string | null;
  closedAt: string | null;
}

export interface AdminSupplement {
  details: SupplementDetails;
  version: string;
  releasedPurchaseLists: readonly PurchaseList[];
  releasedAllocationIds?: readonly string[] | null;
}

export interface SupplementReview {
  reviewToken: string;
  details: SupplementDetails;
  currentTotal: string;
  proposedTotal: string;
  warnings: readonly string[];
}
