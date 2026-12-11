import { ComparisonMethod } from '../../../shared/purchasing/comparison-methods';

export interface DraftPricingReviewRequest {
  method: ComparisonMethod;
  choices: readonly { lineId: string; retailerId: string }[];
  fractionalMetreObservationIds: readonly string[];
  applyLineIds: readonly string[];
  comparisonToken: string | null;
}

export interface DraftPriceOption {
  retailerId: string;
  retailerName: string;
  observationId: string;
  unitPrice: string;
  basis: string;
  purchaseCost: string;
  requiredPurchaseCost: string | null;
  commercialTotal: string;
  canSellFractionalMetres: boolean;
}

export interface DraftPricingRow {
  lineId: string;
  name: string;
  quantity: number;
  requiredQuantity: number;
  optionalQuantity: number;
  quantityUnit: string;
  currentRetailerId: string | null;
  currentObservationId: string | null;
  currentRetailer: string | null;
  currentPrice: string | null;
  currentBasis: string | null;
  currentCommercialTotal: string | null;
  options: readonly DraftPriceOption[];
  proposed: DraftPriceOption | null;
  changesSelection: boolean;
}

export interface DraftPricingReview {
  comparisonToken: string;
  previewToken: string;
  method: ComparisonMethod;
  complete: boolean;
  canApply: boolean;
  estimatedPurchaseCost: string;
  purchaseAllocations: readonly {
    material: string;
    retailer: string;
    lineIds: readonly string[];
    quantity: number;
    unit: string;
    cost: string;
  }[];
  unestimatedLineIds: readonly string[];
  coverage: readonly { retailerId: string; retailerName: string; missingLineIds: readonly string[]; completePurchaseCost: string | null }[];
  rows: readonly DraftPricingRow[];
}
