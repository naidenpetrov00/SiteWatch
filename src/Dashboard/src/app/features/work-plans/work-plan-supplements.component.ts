import { DatePipe, DecimalPipe, NgTemplateOutlet } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { FormField, form, maxLength, required } from '@angular/forms/signals';
import { MatButtonModule } from '@angular/material/button';
import { injectQuery } from '@tanstack/angular-query-experimental';

import { formatExactEuro, parseEuroInput } from '../../shared/purchasing/exact-euro';
import { getOfferError } from '../offers/utils/offer-error';
import { DashboardProductLookup } from '../products/models/dashboard-product.models';
import { DashboardProductsService } from '../products/services/dashboard-products.service';
import {
  AdminSupplement, SupplementAction, SupplementDetails, SupplementDraftRequest,
  SupplementKind, SupplementReview, WorkPlanDetails
} from './work-plan.models';
import { WorkPlansService } from './work-plans.service';

interface EditorRow {
  id: number;
  action: SupplementAction;
  kind: SupplementKind;
  targetId: string;
  name: string;
  quantity: string;
  unit: string;
  productId: string;
}

@Component({
  selector: 'app-work-plan-supplements',
  imports: [DatePipe, DecimalPipe, NgTemplateOutlet, FormField, MatButtonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './work-plan-supplements.component.html',
  styleUrl: './work-plan-controls.css',
  styles: ['fieldset, .supplement-history { margin-block: .75rem; } label { display: grid; gap: .25rem; } textarea { width: min(100%, 48rem); }']
})
export class WorkPlanSupplementsComponent {
  private readonly service = inject(WorkPlansService);
  private readonly products = inject(DashboardProductsService);
  private nextRowId = 0;
  readonly plan = input.required<WorkPlanDetails>();
  readonly summary = computed(() => this.plan().summary);
  readonly targets = computed(() => this.plan().supplementTargets ?? []);
  readonly money = formatExactEuro;
  readonly busy = signal(false);
  readonly error = signal('');
  readonly feedback = signal('');
  readonly editing = signal(false);
  readonly draft = signal<AdminSupplement | null>(null);
  readonly review = signal<SupplementReview | null>(null);
  readonly rows = signal<EditorRow[]>([]);
  readonly catalogRow = signal<number | null>(null);
  readonly productsFound = signal<readonly DashboardProductLookup[]>([]);
  readonly history = injectQuery(() => {
    const { siteId, proposalId } = this.summary();
    return {
      queryKey: ['work-plans', 'supplements', siteId, proposalId],
      queryFn: () => this.service.supplements(siteId, proposalId)
    };
  });
  readonly savedDraft = computed(() => this.history.data()?.find(item => item.details.status === 'Draft'));
  readonly pending = computed(() => this.history.data()?.some(item => item.details.status === 'Pending') ?? false);
  readonly labels: Record<SupplementAction, string> = {
    Add: 'Add',
    Remove: 'Remove',
    CorrectQuantity: 'Correct quantity',
    Reference: 'Affected position'
  };

  private readonly model = signal({ reason: '', price: '0.00', days: '' });
  readonly fields = form(this.model, paths => {
    required(paths.reason, { message: 'Enter the reason.' });
    maxLength(paths.reason, 2000, { message: 'Use at most 2,000 characters for the reason.' });
    required(paths.price, { message: 'Enter the net price change.' });
  });

  edit(item: AdminSupplement | null, preserveFeedback = false): void {
    this.draft.set(item);
    this.review.set(null);
    this.catalogRow.set(null);
    this.productsFound.set([]);
    this.error.set('');
    if (!preserveFeedback) this.feedback.set('');
    const details = item?.details;
    this.model.set({
      reason: details?.reason ?? '',
      price: details?.priceDelta ?? '0.00',
      days: details?.workingDaysDelta?.toString() ?? ''
    });
    this.rows.set(details?.changes.map(change => {
      const row = change.after ?? change.before!;
      return {
        id: ++this.nextRowId,
        action: change.action,
        kind: row.kind,
        targetId: change.before?.id ?? '',
        name: row.name,
        quantity: row.quantity,
        unit: row.unit,
        productId: row.productId ?? ''
      };
    }) ?? []);
    this.editing.set(true);
  }

  addRow(): void {
    this.rows.update(rows => [...rows, {
      id: ++this.nextRowId, action: 'Add', kind: 'Activity', targetId: '',
      name: '', quantity: '', unit: '', productId: ''
    }]);
  }

  updateRow(id: number, patch: Partial<EditorRow>): void {
    this.rows.update(rows => rows.map(row => row.id === id ? { ...row, ...patch } : row));
  }

  removeRow(id: number): void {
    this.rows.update(rows => rows.filter(row => row.id !== id));
  }

  selectTarget(rowId: number, targetId: string): void {
    const target = this.targets().find(position => position.id === targetId);
    this.updateRow(rowId, { targetId, quantity: target?.quantity ?? '' });
  }

  async searchProduct(rowId: number, term: string): Promise<void> {
    this.catalogRow.set(rowId);
    this.productsFound.set([]);
    await this.perform(async () => this.productsFound.set(await this.products.searchProducts(term)));
  }

  selectProduct(row: EditorRow, product: DashboardProductLookup): void {
    this.updateRow(row.id, {
      productId: product.id,
      name: product.title,
      unit: product.packageQuantity === null ? 'item' : 'package'
    });
    this.catalogRow.set(null);
  }

  async save(event: Event, openReview: boolean): Promise<void> {
    event.preventDefault();
    const { reason, price, days } = this.model();
    const trimmedPrice = price.trim();
    const unsigned = parseEuroInput(trimmedPrice.replace(/^[+-]/, ''));
    const priceDelta = unsigned ? (trimmedPrice.startsWith('-') ? '-' + unsigned : unsigned) : null;
    const daysText = days.trim();
    const workingDaysDelta = daysText === '' ? null : Number(daysText);
    if (!reason.trim() || this.fields().invalid() || priceDelta === null ||
        (workingDaysDelta !== null && (!/^[+-]?\d+$/.test(daysText)
          || workingDaysDelta < -2147483648 || workingDaysDelta > 2147483647))) {
      this.error.set('Enter a reason, a net EUR amount with up to two decimals and a whole number of working days if applicable.');
      return;
    }

    const current = this.draft();
    const request: SupplementDraftRequest = {
      version: current?.version ?? null, reason, priceDelta, workingDaysDelta,
      changes: this.rows().map(row => {
        const add = row.action === 'Add';
        const quantity = (add || row.action === 'CorrectQuantity') && row.quantity.trim()
          ? row.quantity.trim().replace(',', '.') : null;
        return {
          action: row.action, kind: row.kind, targetId: add ? null : row.targetId || null,
          name: add ? row.name : null, quantity,
          unit: add ? row.unit : null,
          productId: add && row.kind === 'Material' ? row.productId || null : null
        };
      })
    };
    const { siteId, proposalId } = this.summary();
    await this.perform(async () => {
      const saved = await this.service.saveSupplement(siteId, proposalId, current?.details.id ?? null, request);
      this.edit(saved, true);
      this.feedback.set('Draft saved.');
      await this.service.refresh();
      if (openReview) this.review.set(await this.service.reviewSupplement(siteId, proposalId, saved.details.id));
    });
  }

  async send(): Promise<void> {
    const review = this.review();
    if (!review) return;
    const { siteId, proposalId } = this.summary();
    await this.perform(async () => {
      try {
        await this.service.sendSupplement(siteId, proposalId, review.details.id, review.reviewToken);
        this.closeEditor();
        this.feedback.set('Supplement sent to the client.');
        await this.service.refresh();
      } catch (error) {
        this.review.set(null);
        await this.service.refresh();
        if (error instanceof HttpErrorResponse && error.status === 409) {
          if (!this.pending()) {
            this.review.set(await this.service.reviewSupplement(siteId, proposalId, review.details.id));
            this.feedback.set('Review updated. Check the current terms and warnings before sending.');
            return;
          }
        }
        throw error;
      }
    });
  }

  async discard(): Promise<void> {
    const draft = this.draft();
    if (!draft) {
      this.closeEditor();
      return;
    }

    const { siteId, proposalId } = this.summary();
    await this.perform(async () => {
      await this.service.deleteSupplement(siteId, proposalId, draft.details.id, draft.version);
      this.closeEditor();
      this.feedback.set('Draft discarded.');
      await this.service.refresh();
    });
  }

  async withdraw(item: SupplementDetails): Promise<void> {
    const { siteId, proposalId } = this.summary();
    await this.perform(async () => {
      await this.service.withdrawSupplement(siteId, proposalId, item.id);
      this.feedback.set('Supplement withdrawn.');
      await this.service.refresh();
    });
  }

  closeEditor(): void {
    this.editing.set(false);
    this.review.set(null);
    this.draft.set(null);
  }

  materialName(id: string): string {
    return this.plan().materials?.find(row => row.id === id)?.name ?? 'Material';
  }

  changeLabel(action: SupplementAction): string {
    return this.labels[action];
  }

  priceChange(amount: string): string {
    const sign = !amount.startsWith('-') && /[1-9]/.test(amount) ? '+' : '';
    return sign + this.money(amount);
  }

  private async perform(action: () => Promise<void>): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    this.feedback.set('');
    try {
      await action();
    } catch (error) {
      this.error.set(getOfferError(error, 'The supplement operation could not be completed.'));
    } finally {
      this.busy.set(false);
    }
  }
}
