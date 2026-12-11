import { DecimalPipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal, TemplateRef, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';

import { ComparisonMethod, comparisonMethods } from '../../../../shared/purchasing/comparison-methods';
import {
  RetailerComparisonMatrixComponent, RetailerMatrixColumn, RetailerMatrixRow
} from '../../../../shared/purchasing/retailer-comparison-matrix.component';
import { formatExactEuro } from '../../../../shared/purchasing/exact-euro';
import { DraftPricingReview, DraftPricingReviewRequest } from '../../models/draft-price-review.models';
import type { OfferActivity, OfferPricingMatrix } from '../../models/offer.models';
import { OffersService } from '../../services/offers.service';
import { getOfferError } from '../../utils/offer-error';

@Component({
  selector: 'app-draft-supplier-comparison',
  imports: [DecimalPipe, FormsModule, MatButtonModule, RetailerComparisonMatrixComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './draft-supplier-comparison.component.html',
  styles: `
    :host { display: block; min-inline-size: 0; max-inline-size: 100%; }
    fieldset { display: grid; grid-template-columns: minmax(0, 1fr); gap: .85rem; border: 0; margin: 0; padding: 0; min-inline-size: 0; max-inline-size: 100%; }
    .comparison-controls { display: flex; flex-wrap: wrap; align-items: center; gap: .75rem; }
    label { display: inline-flex; flex-wrap: wrap; align-items: center; gap: .55rem; min-inline-size: 0; }
    select { font: inherit; color: inherit; background: var(--sw-panel); padding: .35rem; border: 1px solid var(--mat-sys-outline); border-radius: .4rem; max-inline-size: 100%; }
    .change-list { display: grid; gap: .55rem; padding-inline-start: 1.25rem; }
    .change-list label { flex-wrap: wrap; }
    .comparison-estimate { padding: .85rem; border: 1px solid var(--mat-sys-outline-variant); border-radius: .75rem; }
    [role='alert'] { color: var(--mat-sys-error); }
  `
})
export class DraftSupplierComparisonComponent {
  private readonly offers = inject(OffersService);
  readonly siteId = input.required<string>();
  readonly offerId = input.required<string>();
  readonly busy = signal(false);
  readonly activities = input.required<readonly OfferActivity[]>();
  readonly matrix = input<OfferPricingMatrix>();
  readonly canEditQuote = input(true);
  readonly editable = input(true);
  readonly pricingUnavailable = input(false);
  readonly productChanging = input(false);
  readonly rowActions = input<TemplateRef<{ $implicit: RetailerMatrixRow }>>();
  readonly cellActions = input<TemplateRef<{ $implicit: RetailerMatrixRow; retailerId: string }>>();
  readonly columnActions = input<TemplateRef<{ $implicit: RetailerMatrixColumn }>>();
  readonly methods = comparisonMethods;
  readonly money = formatExactEuro;
  readonly method = signal<ComparisonMethod>('Manual');
  readonly choices = signal<ReadonlyMap<string, string>>(new Map());
  readonly fractionalMetreIds = signal<ReadonlySet<string>>(new Set());
  readonly review = signal<{
    request: DraftPricingReviewRequest; result: DraftPricingReview; scope: string; matrix: OfferPricingMatrix | undefined
  } | null>(null);
  readonly excludedIds = signal<ReadonlySet<string>>(new Set());
  readonly error = signal('');
  readonly feedback = signal('');
  readonly columns = computed<readonly RetailerMatrixColumn[]>(() => {
    const coverage = this.review()?.result.coverage ?? [];
    return this.matrix()?.retailers.map(retailer => ({
      id: retailer.retailerId, name: retailer.displayName,
      completeCost: coverage.find(item => item.retailerId === retailer.retailerId)?.completePurchaseCost ?? null
    })) ?? [];
  });
  readonly requiredProductMissing = computed(() => this.activities().some(activity =>
    activity.sections.some(section => section.productRequirements.some(requirement =>
      requirement.isRequired && !requirement.productLine))));
  readonly rows = computed<readonly RetailerMatrixRow[]>(() => {
    const pricing = new Map(this.matrix()?.products.map(row => [row.offerProductLineId, row] as const));
    const reviewed = new Map(this.review()?.result.rows.map(row => [row.lineId, row] as const));
    return this.activities().flatMap(activity => activity.sections.flatMap(section =>
      section.productRequirements.map(requirement => {
        const product = requirement.productLine;
        const line = product ? pricing.get(product.id) : undefined;
        const row = product ? reviewed.get(product.id) : undefined;
        const selected = line?.selectedPrice;
        return {
          id: product?.id ?? requirement.id,
          requirementId: requirement.id,
          context: [activity.name, section.name, requirement.productTypeName].filter(Boolean).join(' · '),
          name: product?.title ?? 'Select a product',
          productMissing: !product,
          required: line?.requiredQuantity ?? product?.requiredQuantity ?? (requirement.isRequired ? requirement.calculatedQuantity : 0),
          optional: line?.optionalQuantity ?? product?.optionalQuantity ?? (requirement.isRequired ? 0 : requirement.calculatedQuantity),
          quantityUnit: product ? row?.quantityUnit ?? (product.packageQuantity ? 'packs' : 'items') : null,
          quotes: new Map(row?.options.map(option => [option.retailerId, option] as const)),
          savedQuote: selected ? {
            observationId: selected.retailerPriceObservationId, retailerId: selected.retailerId,
            retailerName: selected.retailerDisplayName, unitPrice: selected.exactAmount ?? selected.amount.toString(),
            basis: selected.basis
          } : null,
          proposedRetailerId: row && !this.excludedIds().has(row.lineId) ? row.proposed?.retailerId ?? null : null
        };
      })));
  });
  readonly changedRows = computed(() => this.review()?.result.rows.filter(row => row.changesSelection) ?? []);
  readonly mixedCompleteList = computed(() => {
    const result = this.review()?.result;
    return result?.method === 'CheapestCompleteList'
      && new Set(result.rows.flatMap(row => row.proposed ? [row.proposed.retailerId] : [])).size > 1;
  });
  readonly noCompleteRetailer = computed(() => {
    const result = this.review()?.result;
    return result?.method === 'CheapestCompleteList' && result.rows.length > 0
      && !result.coverage.some(retailer => retailer.missingLineIds.length === 0);
  });
  readonly coverageGaps = computed(() => this.review()?.result.coverage.filter(retailer => retailer.missingLineIds.length) ?? []);
  readonly canApply = computed(() => !this.busy() && this.editable() && !this.pricingUnavailable()
    && !this.productChanging() && this.canEditQuote() && this.review()?.matrix === this.matrix()
    && this.review()?.result.canApply === true);
  private lastMatrix: OfferPricingMatrix | undefined;

  constructor() {
    effect(() => {
      const matrix = this.matrix();
      if (this.pricingUnavailable()) {
        this.lastMatrix = undefined;
        this.review.set(null);
        return;
      }
      if (!matrix || !this.editable() || this.productChanging() || this.busy() || matrix === this.lastMatrix) return;
      this.lastMatrix = matrix;
      untracked(() => void this.compare());
    });
  }

  hasUnsavedEdits(): boolean {
    return this.choices().size > 0 || this.fractionalMetreIds().size > 0
      || this.excludedIds().size > 0 || this.review()?.result.canApply === true;
  }

  discardEdits(): void {
    this.choices.set(new Map());
    this.excludedIds.set(new Set());
    this.fractionalMetreIds.set(new Set());
    this.review.set(null);
  }

  async changeMethod(method: ComparisonMethod): Promise<void> {
    if (this.busy()) return;
    const choices = new Map<string, string>();
    if (method === 'Manual' && this.mixedCompleteList()) {
      for (const row of this.review()?.result.rows ?? []) {
        if (row.proposed) choices.set(row.lineId, row.proposed.retailerId);
      }
    }
    this.method.set(method);
    this.choices.set(choices);
    this.excludedIds.set(new Set());
    this.review.set(null);
    await this.compare();
  }

  updateChoice(lineId: string, retailerId: string): void {
    if (this.busy()) return;
    this.choices.update(choices => {
      const updated = new Map(choices);
      if (retailerId) {
        updated.set(lineId, retailerId);
      } else {
        updated.delete(lineId);
      }
      return updated;
    });
    void this.compare();
  }

  includeRow(lineId: string, checked: boolean): void {
    if (this.busy()) return;
    this.excludedIds.update(ids => {
      const next = new Set(ids);
      if (checked) next.delete(lineId);
      else next.add(lineId);
      return next;
    });
    void this.compare();
  }

  setFractionalMetres(observationId: string, checked: boolean): void {
    if (this.busy()) return;
    this.fractionalMetreIds.update(ids => {
      const updated = new Set(ids);
      if (checked) {
        updated.add(observationId);
      } else {
        updated.delete(observationId);
      }
      return updated;
    });
    void this.compare();
  }

  compare(): Promise<void> {
    if (!this.editable() || this.pricingUnavailable()) return Promise.resolve();
    return this.run(() => this.loadReview());
  }

  refreshAfterProductChange(): Promise<void> {
    this.review.set(null);
    if (!this.editable() || this.pricingUnavailable()) return Promise.resolve();
    this.lastMatrix = this.matrix();
    return this.run(() => this.reloadQuotes());
  }

  private async loadReview(): Promise<void> {
    const scope = this.scope();
    const matrix = this.matrix();
    const request = this.request();
    const result = await this.offers.reviewDraftPricing(this.siteId(), this.offerId(), request);
    if (this.scope() !== scope || this.pricingUnavailable()) return;

    const changed = result.rows.filter(row => row.changesSelection);
    const completeList = result.method === 'CheapestCompleteList';
    const applyLineIds = completeList && !result.complete ? [] : changed
      .filter(row => completeList || !this.excludedIds().has(row.lineId)).map(row => row.lineId);
    if (!applyLineIds.length) {
      this.review.set({ request, result, scope, matrix });
      return;
    }

    const selected = { ...request, applyLineIds, comparisonToken: result.comparisonToken };
    const preview = await this.offers.reviewDraftPricing(this.siteId(), this.offerId(), selected);
    if (this.scope() === scope && !this.pricingUnavailable()) {
      this.review.set({ request: selected, result: preview, scope, matrix });
    }
  }

  async apply(): Promise<boolean> {
    const reviewed = this.review();
    if (!reviewed || !this.canApply()) {
      return false;
    }

    let applied = false;
    await this.run(async () => {
      await this.offers.applyDraftPricing(this.siteId(), this.offerId(), reviewed.request,
        reviewed.result.previewToken);
      this.discardEdits();
      this.feedback.set('Selected catalogue prices applied.');
      applied = true;
      this.method.set('Manual');
      await this.loadReview();
    });
    return applied;
  }

  rowNames(review: DraftPricingReview, ids: readonly string[]): string {
    return review.rows.filter(row => ids.includes(row.lineId)).map(row => row.name).join(', ');
  }

  private scope(): string {
    return `${this.siteId()}/${this.offerId()}`;
  }

  private request(): DraftPricingReviewRequest {
    return {
      method: this.method(),
      choices: [...this.choices()].map(([lineId, retailerId]) => ({ lineId, retailerId })),
      fractionalMetreObservationIds: [...this.fractionalMetreIds()],
      applyLineIds: [],
      comparisonToken: null
    };
  }

  private async run(action: () => Promise<void>): Promise<void> {
    if (this.busy()) {
      return;
    }
    const scope = this.scope();
    this.busy.set(true);
    this.error.set('');
    this.feedback.set('');
    try {
      await action();
    } catch (error) {
      if (this.scope() !== scope) return;
      if (error instanceof HttpErrorResponse && error.status === 409) {
        this.review.set(null);
        try {
          const [quotes, workspace] = await Promise.allSettled([
            this.reloadQuotes(),
            this.offers.refreshOfferWorkspace(this.siteId(), this.offerId())
          ]);
          if (this.scope() !== scope) return;
          if (quotes.status === 'rejected') throw quotes.reason;
          this.feedback.set('Quotes refreshed. Review the current selections before applying.');
          if (workspace.status === 'rejected') {
            this.error.set(getOfferError(workspace.reason, 'The offer summary could not be refreshed.'));
          }
        } catch (refreshError) {
          this.error.set(getOfferError(refreshError, 'Could not refresh prices. Retry the comparison.'));
        }
      } else {
        this.review.set(null);
        this.error.set(getOfferError(error, 'Supplier prices could not be compared or applied.'));
      }
    } finally {
      this.busy.set(false);
    }
  }

  private async reloadQuotes(): Promise<void> {
    const scope = this.scope();
    const request = { ...this.request(), choices: [], fractionalMetreObservationIds: [] };
    const fresh = await this.offers.reviewDraftPricing(this.siteId(), this.offerId(), request);
    if (this.scope() !== scope) return;

    // Keep only overrides that still have a comparable quote in this offer.
    const choices = new Map<string, string>();
    const fractional = new Set<string>();
    for (const row of fresh.rows) {
      for (const option of row.options) {
        if (this.choices().get(row.lineId) === option.retailerId) choices.set(row.lineId, option.retailerId);
        if (option.canSellFractionalMetres && this.fractionalMetreIds().has(option.observationId)) {
          fractional.add(option.observationId);
        }
      }
    }
    this.choices.set(choices);
    this.fractionalMetreIds.set(fractional);
    await this.loadReview();
  }
}
