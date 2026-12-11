import { DecimalPipe, NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, input, output, TemplateRef } from '@angular/core';

import { formatExactEuro } from './exact-euro';

export interface RetailerMatrixColumn {
  id: string;
  name: string;
  completeCost: string | null;
}

export interface RetailerMatrixQuote {
  retailerId: string;
  observationId: string;
  unitPrice: string;
  basis: string;
  purchaseCost: string;
  requiredPurchaseCost: string | null;
  canSellFractionalMetres: boolean;
}

export interface RetailerMatrixRow {
  id: string;
  requirementId?: string;
  context?: string;
  productMissing?: boolean;
  name: string;
  required: number;
  optional: number;
  quantityUnit: string | null;
  quotes: ReadonlyMap<string, RetailerMatrixQuote>;
  savedQuote: Pick<RetailerMatrixQuote, 'retailerId' | 'observationId' | 'unitPrice' | 'basis'> & {
    retailerName: string;
  } | null;
  proposedRetailerId: string | null;
}

@Component({
  selector: 'app-retailer-comparison-matrix',
  imports: [DecimalPipe, NgTemplateOutlet],
  templateUrl: './retailer-comparison-matrix.component.html',
  styleUrl: './retailer-comparison-matrix.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class RetailerComparisonMatrixComponent {
  readonly columns = input.required<readonly RetailerMatrixColumn[]>();
  readonly rows = input.required<readonly RetailerMatrixRow[]>();
  readonly currentSelectionLabel = input('Current selection');
  readonly showComparison = input(true);
  readonly choices = input.required<ReadonlyMap<string, string>>();
  readonly fractionalMetres = input.required<ReadonlySet<string>>();
  readonly rowActions = input<TemplateRef<{ $implicit: RetailerMatrixRow }>>();
  readonly cellActions = input<TemplateRef<{ $implicit: RetailerMatrixRow; retailerId: string }>>();
  readonly columnActions = input<TemplateRef<{ $implicit: RetailerMatrixColumn }>>();
  readonly choice = output<{ rowId: string; retailerId: string }>();
  readonly fractionalChange = output<{ observationId: string; checked: boolean }>();
  readonly money = formatExactEuro;
}
