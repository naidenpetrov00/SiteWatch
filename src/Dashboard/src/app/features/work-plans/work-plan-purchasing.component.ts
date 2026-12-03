import { DatePipe, DecimalPipe, NgTemplateOutlet } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { ComparisonMethod, comparisonMethods } from '../../shared/purchasing/comparison-methods';
import { formatExactEuro, parseEuroInput } from '../../shared/purchasing/exact-euro';

import { getOfferError } from '../offers/utils/offer-error';
import { DashboardRetailerLookup } from '../retailers/models/dashboard-retailer.models';
import { DashboardRetailersService } from '../retailers/services/dashboard-retailers.service';
import {
  PurchaseChoice, PurchaseDelivery, PurchaseEvidence, PurchaseList, PurchaseOption,
  PurchasePreview, PurchasePreviewRequest, PurchaseRow, PurchaseStatus,
  PurchaseUnit, WorkPlanDetails
} from './work-plan.models';
import { WorkPlansService } from './work-plans.service';

@Component({
  selector: 'app-work-plan-purchasing',
  imports: [DatePipe, DecimalPipe, FormsModule, MatButtonModule, NgTemplateOutlet],
  templateUrl: './work-plan-purchasing.component.html',
  styleUrls: ['./work-plan-controls.css', './work-plan-purchasing.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class WorkPlanPurchasingComponent {
  private readonly service = inject(WorkPlansService);
  private readonly retailers = inject(DashboardRetailersService);
  readonly plan = input.required<WorkPlanDetails>();
  readonly methods = comparisonMethods;
  readonly method = signal<ComparisonMethod>('Manual');
  readonly evidence = signal<ReadonlyMap<string, PurchaseEvidence>>(new Map());
  readonly choices = signal<ReadonlyMap<string, PurchaseChoice>>(new Map());
  readonly applyIds = signal<ReadonlySet<string>>(new Set());
  readonly removeIds = signal<ReadonlySet<string>>(new Set());
  private readonly delivery = signal<ReadonlyMap<string, string>>(new Map());
  readonly money = formatExactEuro;
  readonly comparison = signal<PurchasePreview | null>(null);
  readonly reviewed = signal<{ request: PurchasePreviewRequest; result: PurchasePreview } | null>(null);
  readonly busy = signal(false);
  readonly error = signal('');
  readonly feedback = signal('');

  readonly materials = computed(() => new Map((this.plan().materials ?? []).map(row => [row.id, row])));
  readonly upcomingOrders = computed(() => (this.plan().lists ?? []).filter(list => this.hasPlannedRows(list)).length);
  readonly remaining = computed(() => {
    const placed = new Set((this.plan().lists ?? []).flatMap(list => list.rows)
      .filter(row => row.status !== 'Planned').map(row => row.materialId));
    return [...this.materials().values()].filter(material => !placed.has(material.id));
  });
  readonly selectedRetailers = computed(() => {
    const retailers = new Map<string, string>();
    for (const row of this.comparison()?.rows ?? []) {
      if (row.proposed && this.applyIds().has(row.materialId)) {
        retailers.set(row.proposed.retailerId, row.proposed.retailerName);
      }
    }

    return [...retailers].map(([id, name]) => ({ id, name }));
  });

  readonly quoteMaterialId = signal('');
  readonly quoteMaterial = computed(() => this.materials().get(this.quoteMaterialId()));
  readonly quoteSearch = signal('');
  readonly quoteRetailers = signal<readonly DashboardRetailerLookup[]>([]);
  readonly quoteRetailerId = signal('');
  readonly quoteUnitCode = signal('');
  readonly quotePrice = signal('');
  readonly quotePackageSize = signal<number | null>(null);
  readonly quoteQuantity = signal<number | null>(null);
  readonly quoteWhole = signal(true);
  readonly quoteUnits = computed(() => {
    const row = this.quoteMaterial();
    if (!row) {
      return [];
    }

    if (!row.productId) {
      return [row.unit];
    }

    if (row.packageSize === null) {
      return ['item', 'package'];
    }

    if (row.packageUnit === 'piece') {
      return ['package', 'item'];
    }

    return row.packageUnit === 'm' ? ['package', 'm'] : ['package'];
  });

  async changeMethod(method: ComparisonMethod): Promise<void> {
    this.method.set(method);
    this.choices.set(new Map());
    this.applyIds.set(new Set());
    this.removeIds.set(new Set());
    this.reviewed.set(null);
    await this.compare();
  }

  compare(): Promise<void> {
    this.reviewed.set(null);
    return this.fetchPreview(false);
  }

  reviewChanges(): Promise<void> {
    return this.fetchPreview(true);
  }

  private async fetchPreview(includeChanges: boolean): Promise<void> {
    const plan = this.plan();
    const remaining = new Set(this.remaining().map(row => row.id));
    const delivery: PurchaseDelivery[] = [];
    if (includeChanges) {
      for (const retailer of this.selectedRetailers()) {
        const list = this.upcomingList(retailer.id);
        const value = this.delivery().get(this.deliveryKey(retailer.id));
        if (value === undefined) {
          continue;
        }

        const amount = parseEuroInput(value);
        if (amount === undefined) {
          this.error.set(`Enter a valid EUR delivery cost for ${retailer.name}.`);
          return;
        }

        delivery.push({ retailerId: retailer.id, listId: list?.id ?? null, amount });
      }
    }

    const request: PurchasePreviewRequest = {
      version: plan.version,
      method: this.method(),
      choices: [...this.choices().values()].filter(item => remaining.has(item.materialId)),
      evidence: [...this.evidence().values()].filter(item => remaining.has(item.materialId)),
      delivery,
      applyMaterialIds: includeChanges ? [...this.applyIds()].filter(id => remaining.has(id)) : [],
      removeMaterialIds: includeChanges ? [...this.removeIds()].filter(id => remaining.has(id)) : []
    };

    await this.perform(async () => {
      const result = await this.service.preview(plan.summary.siteId, plan.summary.proposalId, request);
      this.comparison.set(result);
      this.reviewed.set(includeChanges ? { request, result } : null);
    });
  }

  choose(option: PurchaseOption): void {
    this.reviewed.set(null);
    const choice = this.asChoice(option);
    this.choices.update(choices => new Map(choices).set(option.materialId, choice));
  }

  useRecommendation(materialId: string): void {
    this.reviewed.set(null);
    this.choices.update(choices => {
      const updated = new Map(choices);
      updated.delete(materialId);
      return updated;
    });
  }

  isChosen(option: PurchaseOption): boolean {
    const choice = this.choices().get(option.materialId);
    return choice !== undefined && this.key(choice) === this.key(option);
  }

  verify(option: PurchaseOption, available: number | null): void {
    this.reviewed.set(null);
    const key = this.key(option);
    const price = this.evidence().get(key)?.quotePrice ?? null;
    this.evidence.update(evidence => new Map(evidence).set(key, {
      ...this.asChoice(option), quotePrice: price, verifiedQuantity: available
    }));
  }

  verified(option: PurchaseOption): number | null {
    const entry = this.evidence().get(this.key(option));
    return entry === undefined ? option.verifiedQuantity : entry.verifiedQuantity;
  }

  check(materialId: string, action: 'apply' | 'remove', checked: boolean): void {
    this.reviewed.set(null);
    const selected = action === 'apply' ? this.applyIds : this.removeIds;
    const other = action === 'apply' ? this.removeIds : this.applyIds;
    selected.update(ids => {
      const updated = new Set(ids);
      if (checked) {
        updated.add(materialId);
      } else {
        updated.delete(materialId);
      }
      return updated;
    });

    if (checked) {
      other.update(ids => {
        const updated = new Set(ids);
        updated.delete(materialId);
        return updated;
      });
    }
  }

  reviewAllReady(preview: PurchasePreview): void {
    this.reviewed.set(null);
    this.applyIds.set(new Set(preview.rows.filter(row => row.proposed?.availability === 'Available')
      .map(row => row.materialId)));
    this.removeIds.set(new Set());
  }

  setDelivery(retailerId: string, amount: string): void {
    this.reviewed.set(null);
    this.delivery.update(costs => new Map(costs).set(this.deliveryKey(retailerId), amount));
  }

  deliveryAmount(retailerId: string): string {
    return this.delivery().get(this.deliveryKey(retailerId))
      ?? this.upcomingList(retailerId)?.deliveryCost ?? '';
  }

  private deliveryKey(retailerId: string): string {
    const list = this.upcomingList(retailerId);
    return list?.id ?? `${retailerId}/${this.plan().version}`;
  }

  private upcomingList(retailerId: string) {
    return this.plan().lists?.find(list => list.retailerId === retailerId && !list.hasPlacedOrder);
  }

  confirm(): Promise<void> {
    const review = this.reviewed();
    const plan = this.plan();
    if (!review?.result.canConfirm || review.request.version !== plan.version) {
      return Promise.resolve();
    }

    return this.perform(async () => {
      await this.service.confirm(plan.summary.siteId, plan.summary.proposalId, review.request, review.result.previewToken);
      await this.service.refresh();
      this.clearReview();
      this.feedback.set('Selected purchase changes saved.');
    });
  }

  advance(row: PurchaseRow, status: PurchaseStatus): Promise<void> {
    const plan = this.plan();
    return this.perform(async () => {
      await this.service.advance(plan.summary.siteId, plan.summary.proposalId, plan.version, row.materialId, status);
      await this.service.refresh();
      this.clearReview();
      this.feedback.set(`Purchase row marked ${status}.`);
    });
  }

  async searchRetailers(): Promise<void> {
    const term = this.quoteSearch().trim();
    this.selectQuoteRetailer('');
    await this.perform(async () => {
      const options = await this.retailers.searchRetailers(term);
      if (this.quoteSearch().trim() === term) {
        this.quoteRetailers.set(options);
      }
    });
  }

  selectQuoteMaterial(materialId: string): void {
    this.quoteMaterialId.set(materialId);
    this.selectQuoteUnit(this.quoteUnits()[0] ?? '');
  }

  selectQuoteRetailer(retailerId: string): void {
    this.quoteRetailerId.set(retailerId);
    this.resetQuoteAmounts();
  }

  selectQuoteUnit(code: string): void {
    this.quoteUnitCode.set(code);
    this.quoteWhole.set(true);
    this.quotePackageSize.set(code === 'package' ? this.quoteMaterial()?.packageSize ?? null : null);
    this.resetQuoteAmounts();
  }

  setQuotePackageSize(size: number | null): void {
    this.quotePackageSize.set(size);
    this.resetQuoteAmounts();
  }

  setQuoteWhole(whole: boolean): void {
    this.quoteWhole.set(whole);
    this.quoteQuantity.set(null);
  }

  private resetQuoteAmounts(): void {
    this.quotePrice.set('');
    this.quoteQuantity.set(null);
  }

  async addQuote(): Promise<void> {
    const material = this.quoteMaterial();
    const code = this.quoteUnitCode();
    const retailerId = this.quoteRetailerId();
    const price = parseEuroInput(this.quotePrice());
    if (!material || !retailerId || !code || !price || price === '0.00') {
      this.error.set('Select a material, retailer and positive unit price.');
      return;
    }

    const packageUnit = code === 'package' && material.productId !== null;
    const size = packageUnit ? this.quotePackageSize() : null;
    const baseUnit = packageUnit ? material.packageUnit ?? 'piece' : null;
    if (packageUnit && (size === null || size <= 0 || (baseUnit === 'piece' && !Number.isInteger(size)))) {
      this.error.set('Enter the quantity in each package. Packages measured in pieces require a whole piece count.');
      return;
    }

    const unit: PurchaseUnit = {
      code,
      packageSize: size,
      packageUnit: baseUnit,
      whole: material.productId && (code === 'item' || code === 'package') ? true : this.quoteWhole()
    };
    const entry: PurchaseEvidence = {
      materialId: material.id, retailerId, unit, quotePrice: price, verifiedQuantity: this.quoteQuantity()
    };
    this.evidence.update(evidence => new Map(evidence).set(this.key(entry), entry));
    await this.compare();
  }

  materialName(id: string): string {
    return this.materials().get(id)?.name ?? 'Material';
  }

  coverageNames(ids: readonly string[]): string {
    return ids.map(id => this.materialName(id)).join(', ');
  }

  hasPlannedRows(list: PurchaseList): boolean {
    return list.rows.some(row => row.status === 'Planned');
  }

  unitLabel(unit: PurchaseUnit): string {
    return unit.packageSize === null ? unit.code : `${unit.code} (${unit.packageSize} ${unit.packageUnit})`;
  }

  key(choice: PurchaseChoice): string {
    const unit = choice.unit;
    return JSON.stringify([choice.materialId, choice.retailerId, unit.code, unit.packageSize, unit.packageUnit, unit.whole]);
  }

  private asChoice(option: PurchaseOption): PurchaseChoice {
    return { materialId: option.materialId, retailerId: option.retailerId, unit: option.unit };
  }

  private clearReview(): void {
    this.delivery.set(new Map());
    this.applyIds.set(new Set());
    this.removeIds.set(new Set());
    this.comparison.set(null);
    this.reviewed.set(null);
  }

  private async perform(action: () => Promise<void>): Promise<void> {
    if (this.busy()) {
      return;
    }

    this.error.set('');
    this.feedback.set('');
    this.busy.set(true);
    try {
      await action();
    } catch (error) {
      this.error.set(getOfferError(error, 'The purchasing operation could not be completed.'));
      if (error instanceof HttpErrorResponse && error.status === 409) {
        this.clearReview();
        await this.service.refresh();
      }
    } finally {
      this.busy.set(false);
    }
  }
}
