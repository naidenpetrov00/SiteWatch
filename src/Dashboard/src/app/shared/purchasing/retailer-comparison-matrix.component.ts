import { DecimalPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';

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
  name: string;
  required: number;
  optional: number;
  quotes: ReadonlyMap<string, RetailerMatrixQuote>;
  currentRetailerId: string | null;
  proposedRetailerId: string | null;
}

@Component({
  selector: 'app-retailer-comparison-matrix',
  imports: [DecimalPipe],
  templateUrl: './retailer-comparison-matrix.component.html',
  styleUrl: './retailer-comparison-matrix.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class RetailerComparisonMatrixComponent {
  readonly columns = input.required<readonly RetailerMatrixColumn[]>();
  readonly rows = input.required<readonly RetailerMatrixRow[]>();
  readonly choices = input.required<ReadonlyMap<string, string>>();
  readonly fractionalMetres = input.required<ReadonlySet<string>>();
  readonly choice = output<{ rowId: string; retailerId: string }>();
  readonly fractionalChange = output<{ observationId: string; checked: boolean }>();
  readonly money = formatExactEuro;
}
