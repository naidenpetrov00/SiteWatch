import { DatePipe, DecimalPipe, NgTemplateOutlet } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, computed, DestroyRef, effect, ElementRef, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { FormField, form, maxLength, required } from '@angular/forms/signals';
import { MatButtonModule } from '@angular/material/button';
import { injectQuery } from '@tanstack/angular-query-experimental';

import { formatExactEuro, parseEuroInput } from '../../shared/purchasing/exact-euro';
import { getOfferError } from '../offers/utils/offer-error';
import { DashboardProductLookup } from '../products/models/dashboard-product.models';
import { DashboardProductsService } from '../products/services/dashboard-products.service';
import {
  AdminSupplement, SupplementAction, SupplementDetails, SupplementDraftRequest,
  SupplementKind, SupplementPosition, SupplementReview, WorkPlanDetails
} from './work-plan.models';
import { WorkPlanDialogComponent } from './work-plan-dialog.component';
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
  imports: [DatePipe, DecimalPipe, NgTemplateOutlet, FormField, FormsModule, MatButtonModule, WorkPlanDialogComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './work-plan-supplements.component.html',
  styleUrl: './work-plan-controls.css',
  styles: `
    fieldset, .supplement-history { margin-block: .75rem; }
    label { display: grid; gap: .25rem; }
    textarea { width: min(100%, 48rem); }
    .position-results { display: grid; gap: .25rem; max-block-size: 15rem; overflow: auto; margin-block: .5rem; }
    .position-results button { text-align: start; white-space: normal; justify-content: start; padding: .5rem; }
    .supplement-history { padding: .65rem; border: 1px solid var(--mat-sys-outline-variant); border-radius: .5rem; }
    .amounts { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 10rem), 1fr)); gap: .8rem; }
    .amounts div { padding: .6rem; background: var(--mat-sys-surface-container); border-radius: .4rem; }
    .amounts dd { margin: .25rem 0 0; font-weight: 650; font-variant-numeric: tabular-nums; }
  `
})
export class WorkPlanSupplementsComponent {
  private readonly service = inject(WorkPlansService);
  private readonly products = inject(DashboardProductsService);
  private nextRowId = 0;
  private searchRevision = 0;
  private searchTimer?: ReturnType<typeof setTimeout>;
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly pristineDraft = signal('');
  readonly plan = input.required<WorkPlanDetails>();
  readonly selectedSupplement = input<{ id: string } | null>(null);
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
  readonly productTerm = signal('');
  readonly searchingProducts = signal(false);
  readonly productError = signal('');
  readonly targetTerms = signal<ReadonlyMap<number, string>>(new Map());
  readonly targetPicker = signal<number | null>(null);
  readonly pendingSendCheck = signal<SupplementReview | null>(null);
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

  readonly dirty = computed(() => this.fingerprint() !== this.pristineDraft());

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      clearTimeout(this.searchTimer);
      this.searchRevision++;
    });
    effect(onCleanup => {
      const target = this.selectedSupplement();
      const items = this.history.data();
      if (!target || !items?.some(item => item.details.id === target.id)) return;
      const frame = requestAnimationFrame(() => {
        const heading = this.host.nativeElement.querySelector<HTMLElement>('#supplement-' + target.id + ' > summary');
        heading?.focus();
      });
      onCleanup(() => cancelAnimationFrame(frame));
    });
  }

  private fingerprint(): string {
    return JSON.stringify([this.model(), this.rows()]);
  }

  edit(item: AdminSupplement | null, preserveFeedback = false): void {
    this.draft.set(item);
    this.review.set(null);
    this.resetProductSearch();
    this.targetTerms.set(new Map());
    this.targetPicker.set(null);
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
    this.pristineDraft.set(this.fingerprint());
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

  searchTargets(rowId: number, term: string): void {
    this.targetPicker.set(rowId);
    this.targetTerms.update(terms => new Map(terms).set(rowId, term));
  }

  matchingTargets(row: EditorRow): readonly SupplementPosition[] {
    const term = (this.targetTerms().get(row.id) ?? '').trim().toLowerCase();
    return this.targets().filter(position => (row.action !== 'CorrectQuantity' || position.kind === 'Material')
      && (position.name.toLowerCase().includes(term) || position.section?.toLowerCase().includes(term)));
  }

  selectTarget(rowId: number, targetId: string): void {
    const target = this.targets().find(position => position.id === targetId);
    this.updateRow(rowId, { targetId, quantity: target?.quantity ?? '' });
    this.targetPicker.set(null);
  }

  searchProduct(rowId: number, value: string): void {
    this.catalogRow.set(rowId);
    this.productTerm.set(value);
    this.productsFound.set([]);
    this.productError.set('');
    clearTimeout(this.searchTimer);
    const revision = ++this.searchRevision;
    const term = value.trim();
    this.searchingProducts.set(!!term);
    if (!term) return;
    this.searchTimer = setTimeout(async () => {
      try {
        const results = await this.products.searchProducts(term);
        if (revision === this.searchRevision) this.productsFound.set(results);
      } catch (error) {
        if (revision === this.searchRevision) this.productError.set(getOfferError(error, 'Catalog products could not be loaded.'));
      } finally {
        if (revision === this.searchRevision) this.searchingProducts.set(false);
      }
    }, 250);
  }

  selectProduct(row: EditorRow, product: DashboardProductLookup): void {
    this.updateRow(row.id, {
      productId: product.id,
      name: product.title,
      unit: product.packageQuantity === null ? 'item' : 'package'
    });
    this.resetProductSearch();
  }

  private resetProductSearch(): void {
    clearTimeout(this.searchTimer);
    this.searchRevision++;
    this.catalogRow.set(null);
    this.productTerm.set('');
    this.productsFound.set([]);
    this.productError.set('');
    this.searchingProducts.set(false);
  }

  async save(event: Event | null, openReview: boolean, close = false): Promise<void> {
    event?.preventDefault();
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
      if (close) this.closeEditor();
    });
  }

  async send(): Promise<void> {
    const review = this.review();
    if (!review || this.pendingSendCheck() || this.pending()) return;
    const { siteId, proposalId } = this.summary();
    await this.perform(async () => {
      try {
        await this.service.sendSupplement(siteId, proposalId, review.details.id, review.reviewToken);
      } catch (error) {
        if (error instanceof HttpErrorResponse && error.status > 0 && error.status < 500 && error.status !== 409) throw error;
        this.pendingSendCheck.set(review);
        await this.checkSendStatus();
        return;
      }
      this.closeEditor();
      this.feedback.set('Supplement sent to the client.');
      await this.service.refresh();
    });
  }

  retrySendStatus(): Promise<void> {
    return this.perform(() => this.checkSendStatus());
  }

  private async checkSendStatus(): Promise<void> {
    const previous = this.pendingSendCheck();
    if (!previous) return;
    const { siteId, proposalId } = this.summary();
    const history = await this.service.supplements(siteId, proposalId);
    const current = history.find(item => item.details.id === previous.details.id);
    await this.service.refresh();
    if (!current) {
      this.closeEditor();
      this.feedback.set('The supplement draft is no longer available.');
      return;
    }
    if (current.details.sentAt !== null) {
      this.closeEditor();
      this.feedback.set(`The supplement was sent. Current status: ${current.details.status}.`);
      return;
    }
    this.edit(current, true);
    this.pendingSendCheck.set(null);
    if (history.some(item => item.details.status === 'Pending')) {
      this.error.set('Another supplement is awaiting a response. Your draft is saved.');
      return;
    }
    this.review.set(await this.service.reviewSupplement(siteId, proposalId, current.details.id));
    this.feedback.set('Review refreshed. Check the current terms and warnings before sending.');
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
    this.pendingSendCheck.set(null);
    this.resetProductSearch();
    this.review.set(null);
    this.draft.set(null);
  }

  materialName(id: string): string {
    return this.plan().materials?.find(row => row.id === id)?.name ?? 'Material';
  }

  targetName(id: string): string {
    const position = this.targets().find(item => item.id === id);
    return position ? [position.name, position.section].filter(Boolean).join(' · ') : 'Position unavailable';
  }

  workingDays(delta: number | null): string {
    const value = delta ?? 0;
    return value > 0 ? '+' + value : String(value);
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
