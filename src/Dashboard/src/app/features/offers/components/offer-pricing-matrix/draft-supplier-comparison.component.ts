import { DecimalPipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, computed, inject, input, OnInit, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';

import { ComparisonMethod, comparisonMethods } from '../../../../shared/purchasing/comparison-methods';
import {
  RetailerComparisonMatrixComponent, RetailerMatrixColumn, RetailerMatrixRow
} from '../../../../shared/purchasing/retailer-comparison-matrix.component';
import { formatExactEuro } from '../../../../shared/purchasing/exact-euro';
import { DraftPricingReview, DraftPricingReviewRequest } from '../../models/draft-price-review.models';
import { OffersService } from '../../services/offers.service';
import { getOfferError } from '../../utils/offer-error';

@Component({
  selector: 'app-draft-supplier-comparison',
  imports: [DecimalPipe, FormsModule, MatButtonModule, RetailerComparisonMatrixComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './draft-supplier-comparison.component.html',
  styles: `
    fieldset { display: grid; gap: .85rem; border: 0; margin: 0; padding: 0; min-inline-size: 0; }
    .comparison-controls { display: flex; flex-wrap: wrap; align-items: center; gap: .75rem; }
    label { display: inline-flex; align-items: center; gap: .55rem; }
    select { font: inherit; color: inherit; background: var(--sw-panel); padding: .35rem; border: 1px solid var(--mat-sys-outline); border-radius: .4rem; }
    .change-list { display: grid; gap: .55rem; padding-inline-start: 1.25rem; }
    .change-list label { flex-wrap: wrap; }
    .comparison-estimate { padding: .85rem; border: 1px solid var(--mat-sys-outline-variant); border-radius: .75rem; }
    [role='alert'] { color: var(--mat-sys-error); }
  `
})
export class DraftSupplierComparisonComponent implements OnInit {
  private readonly offers = inject(OffersService);
  readonly siteId = input.required<string>();
  readonly offerId = input.required<string>();
  readonly busy = signal(false);
  readonly applied = output<void>();
  readonly methods = comparisonMethods;
  readonly money = formatExactEuro;
  readonly method = signal<ComparisonMethod>('Manual');
  readonly choices = signal<ReadonlyMap<string, string>>(new Map());
  readonly fractionalMetreIds = signal<ReadonlySet<string>>(new Set());
  readonly review = signal<{ request: DraftPricingReviewRequest; result: DraftPricingReview; scope: string } | null>(null);
  readonly confirmedIds = signal<ReadonlySet<string>>(new Set());
  readonly error = signal('');
  readonly feedback = signal('');
  readonly reviewIsCurrent = computed(() => {
    const review = this.review();
    return review !== null && review.scope === this.scope()
      && JSON.stringify(review.request) === JSON.stringify(
        this.request(review.request.applyLineIds, review.request.comparisonToken)
      );
  });
  readonly canReview = computed(() => {
    const result = this.review()?.result;
    return result !== undefined && this.reviewIsCurrent() && this.confirmedIds().size > 0
      && (result.method !== 'CheapestCompleteList'
        || (result.complete && result.rows.filter(row => row.changesSelection).length === this.confirmedIds().size));
  });
  readonly columns = computed<readonly RetailerMatrixColumn[]>(() => this.review()?.result.coverage.map(coverage => ({
    id: coverage.retailerId, name: coverage.retailerName, completeCost: coverage.completePurchaseCost
  })) ?? []);
  readonly rows = computed<readonly RetailerMatrixRow[]>(() => this.review()?.result.rows.map(row => ({
    id: row.lineId, name: row.name, required: row.requiredQuantity, optional: row.optionalQuantity,
    quotes: new Map(row.options.map(option => [option.retailerId, option] as const)),
    currentRetailerId: row.currentRetailerId, proposedRetailerId: row.proposed?.retailerId ?? null
  })) ?? []);
  readonly selectionReviewed = computed(() => {
    const review = this.review();
    const selected = this.confirmedIds();
    return review !== null && this.reviewIsCurrent() && review.request.applyLineIds.length > 0
      && review.request.applyLineIds.length === selected.size
      && review.request.applyLineIds.every(id => selected.has(id));
  });
  readonly canApply = computed(() => this.selectionReviewed() && this.review()?.result.canApply === true);

  ngOnInit(): void {
    void this.compare();
  }

  hasUnsavedEdits(): boolean {
    return this.choices().size > 0 || this.confirmedIds().size > 0 || this.fractionalMetreIds().size > 0;
  }

  discardEdits(): void {
    this.choices.set(new Map());
    this.confirmedIds.set(new Set());
    this.fractionalMetreIds.set(new Set());
    this.review.set(null);
  }

  async changeMethod(method: ComparisonMethod): Promise<void> {
    this.method.set(method);
    this.choices.set(new Map());
    this.confirmedIds.set(new Set());
    this.review.set(null);
    await this.compare();
  }

  updateChoice(lineId: string, retailerId: string): void {
    this.choices.update(choices => {
      const updated = new Map(choices);
      if (retailerId) {
        updated.set(lineId, retailerId);
      } else {
        updated.delete(lineId);
      }
      return updated;
    });
  }

  confirmRow(lineId: string, checked: boolean): void {
    this.confirmedIds.update(ids => {
      const updated = new Set(ids);
      if (checked) {
        updated.add(lineId);
      } else {
        updated.delete(lineId);
      }
      return updated;
    });
  }

  setFractionalMetres(observationId: string, checked: boolean): void {
    this.fractionalMetreIds.update(ids => {
      const updated = new Set(ids);
      if (checked) {
        updated.add(observationId);
      } else {
        updated.delete(observationId);
      }
      return updated;
    });
  }

  confirmAll(review: DraftPricingReview): void {
    this.confirmedIds.set(new Set(review.rows.filter(row => row.changesSelection).map(row => row.lineId)));
  }

  compare(): Promise<void> {
    return this.fetchReview(this.request(), true);
  }

  reviewSelected(): Promise<void> {
    const current = this.review();
    if (!current || !this.canReview()) {
      return Promise.resolve();
    }

    return this.fetchReview(this.request([...this.confirmedIds()], current.result.comparisonToken), false);
  }

  private fetchReview(request: DraftPricingReviewRequest, resetConfirmation: boolean): Promise<void> {
    const scope = this.scope();
    return this.run(async () => {
      const result = await this.offers.reviewDraftPricing(this.siteId(), this.offerId(), request);
      if (this.scope() === scope) {
        if (resetConfirmation) {
          this.confirmedIds.set(new Set());
        }
        this.review.set({ request, result, scope });
      }
    });
  }

  apply(): Promise<void> {
    const reviewed = this.review();
    if (!reviewed || !this.canApply()) {
      return Promise.resolve();
    }

    return this.run(async () => {
      await this.offers.applyDraftPricing(this.siteId(), this.offerId(), reviewed.request,
        reviewed.result.previewToken);
      this.discardEdits();
      this.feedback.set('Selected catalogue prices applied.');
      this.applied.emit();
    });
  }

  rowNames(review: DraftPricingReview, ids: readonly string[]): string {
    return review.rows.filter(row => ids.includes(row.lineId)).map(row => row.name).join(', ');
  }

  private scope(): string {
    return `${this.siteId()}/${this.offerId()}`;
  }

  private request(applyLineIds: readonly string[] = [], comparisonToken: string | null = null): DraftPricingReviewRequest {
    return {
      method: this.method(),
      choices: [...this.choices()].map(([lineId, retailerId]) => ({ lineId, retailerId })),
      fractionalMetreObservationIds: [...this.fractionalMetreIds()],
      applyLineIds,
      comparisonToken
    };
  }

  private async run(action: () => Promise<void>): Promise<void> {
    if (this.busy()) {
      return;
    }
    this.busy.set(true);
    this.error.set('');
    this.feedback.set('');
    try {
      await action();
    } catch (error) {
      this.error.set(getOfferError(error, 'Supplier prices could not be compared or applied.'));
      if (error instanceof HttpErrorResponse && error.status === 409) {
        this.review.set(null);
        this.confirmedIds.set(new Set());
        this.choices.set(new Map());
        this.fractionalMetreIds.set(new Set());
        await this.offers.refreshOfferWorkspace(this.siteId(), this.offerId());
      }
    } finally {
      this.busy.set(false);
    }
  }
}
