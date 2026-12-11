import { DatePipe, DecimalPipe, NgTemplateOutlet } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, computed, DestroyRef, effect, inject, input, output, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatAutocompleteModule } from '@angular/material/autocomplete';
import { MatButtonModule } from '@angular/material/button';

import { comparisonMethods, ComparisonMethod } from '../../shared/purchasing/comparison-methods';
import { formatExactEuro, parseEuroInput } from '../../shared/purchasing/exact-euro';
import { getOfferError } from '../offers/utils/offer-error';
import { DashboardRetailerLookup } from '../retailers/models/dashboard-retailer.models';
import { DashboardRetailersService } from '../retailers/services/dashboard-retailers.service';
import {
  PurchaseChoice, PurchaseDelivery, PurchaseEvidence, PurchaseList, PurchaseOption,
  PurchasePreview, PurchasePreviewRequest, PurchaseRow, PurchaseStatus, PurchaseUnit, WorkPlanDetails, WorkMaterial
} from './work-plan.models';
import { WorkPlanDialogComponent } from './work-plan-dialog.component';
import { WorkPlansService } from './work-plans.service';

interface Review {
  request: PurchasePreviewRequest;
  result: PurchasePreview;
}

interface Selection {
  choices: ReadonlyMap<string, PurchaseChoice>;
  apply: ReadonlySet<string>;
  remove: ReadonlySet<string>;
  excluded: ReadonlySet<string>;
}

interface QuoteEdit {
  material: WorkMaterial;
  retailer: Supplier;
  original: PurchaseOption | null;
  code: string;
  price: string;
  quantity: string;
  size: string;
  whole: boolean;
}

interface Supplier {
  id: string;
  name: string;
}

const emptySelection: Selection = { choices: new Map(), apply: new Set(), remove: new Set(), excluded: new Set() };
const newListId = '00000000-0000-0000-0000-000000000000';

@Component({
  selector: 'app-work-plan-purchasing',
  imports: [DatePipe, DecimalPipe, FormsModule, MatAutocompleteModule, MatButtonModule, NgTemplateOutlet, WorkPlanDialogComponent],
  templateUrl: './work-plan-purchasing.component.html',
  styleUrls: ['./work-plan-controls.css', './work-plan-purchasing.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class WorkPlanPurchasingComponent {
  private readonly service = inject(WorkPlansService);
  private readonly retailers = inject(DashboardRetailersService);
  readonly plan = input.required<WorkPlanDetails>();
  readonly active = input(false);
  readonly supplementSelected = output<string>();
  readonly methods = comparisonMethods;
  readonly money = formatExactEuro;
  readonly method = signal<ComparisonMethod>('Manual');
  readonly materialSearch = signal('');
  readonly retailerSearch = signal('');
  readonly retailerResults = signal<readonly DashboardRetailerLookup[]>([]);
  readonly retailerSearching = signal(false);
  readonly retailerError = signal('');
  readonly hidden = signal<ReadonlySet<string>>(new Set());
  readonly editor = signal<QuoteEdit | null>(null);
  readonly editorError = signal('');
  readonly reviewOpen = signal(false);
  readonly busy = signal(false);
  readonly error = signal('');
  readonly reviewError = signal('');
  readonly feedback = signal('');
  readonly reviewChanges = signal<readonly string[]>([]);
  readonly needsSync = signal<Review | null>(null);
  private readonly staleReview = signal<Review | null>(null);
  private readonly evidence = signal<ReadonlyMap<string, PurchaseEvidence>>(new Map());
  private readonly addedRetailers = signal<ReadonlyMap<string, string>>(new Map());
  private readonly selections = signal<ReadonlyMap<ComparisonMethod, Selection>>(new Map());
  private readonly delivery = signal<ReadonlyMap<string, string>>(new Map());
  private readonly comparison = signal<Review | null>(null);
  private readonly reviewed = signal<Review | null>(null);
  readonly comparisonError = signal('');
  private readonly comparisonRetry = signal(0);
  private readonly reviewRetry = signal(0);
  private searchTimer?: ReturnType<typeof setTimeout>;
  private searchRevision = 0;

  readonly materials = computed(() => new Map((this.plan().materials ?? []).map(row => [row.id, row])));
  readonly remaining = computed(() => [...this.materials().values()].filter(material => material.remainingQuantity > 0));
  readonly coveredNeeds = computed(() => [...this.materials().values()]
    .filter(material => material.committedQuantity || material.requiresUnitReview));
  readonly visibleMaterials = computed(() => {
    const term = this.materialSearch().trim().toLowerCase();
    return this.remaining().filter(material => material.name.toLowerCase().includes(term));
  });
  readonly selection = computed(() => this.selections().get(this.method()) ?? emptySelection);
  private readonly comparisonRequest = computed<PurchasePreviewRequest | null>(() => {
    this.comparisonRetry();
    const remaining = new Set(this.remaining().map(row => row.id));
    if (!remaining.size) return null;
    return {
      version: this.plan().version,
      method: this.method(),
      choices: [...this.selection().choices.values()].filter(item => remaining.has(item.materialId)),
      evidence: [...this.evidence().values()].filter(item => remaining.has(item.materialId)),
      delivery: [], applyMaterialIds: [], removeMaterialIds: []
    };
  }, {
    equal: (previous, next) => JSON.stringify(previous) === JSON.stringify(next)
  });
  readonly comparisonReady = computed(() => this.comparison()?.request === this.comparisonRequest() && !this.comparisonError());
  readonly comparisonLoading = computed(() => !!this.comparisonRequest() && !this.comparisonReady() && !this.comparisonError());
  readonly preview = computed(() => this.comparison()?.result ?? null);
  readonly upcomingOrders = computed(() => this.plan().purchaseTotals?.upcomingOrders
    ?? (this.plan().lists ?? []).filter(list => this.hasPlannedRows(list)).length);
  readonly quoteSaving = signal(false);
  readonly rowsById = computed(() => new Map(this.preview()?.rows.map(row => [row.materialId, row])));
  readonly suppliers = computed(() => {
    const suppliers = new Map(this.preview()?.coverage.map(row => [row.retailerId, row.retailerName]));
    for (const [id, name] of this.addedRetailers()) suppliers.set(id, name);
    return [...suppliers].map(([id, name]) => ({ id, name }));
  });
  readonly coverageBySupplier = computed(() => new Map(this.preview()?.coverage.map(row => [row.retailerId, row])));
  readonly visibleSuppliers = computed(() => this.suppliers().filter(supplier => !this.hidden().has(supplier.id)));
  readonly optionsByCell = computed(() => {
    const cells = new Map<string, PurchaseOption[]>();
    for (const row of this.preview()?.rows ?? []) {
      for (const option of row.options) {
        const key = this.cellKey(row.materialId, option.retailerId);
        const options = cells.get(key) ?? [];
        options.push(option);
        cells.set(key, options);
      }
    }
    return cells;
  });
  readonly completeCosts = computed(() => {
    const preview = this.preview();
    const costs = new Map<string, string>();
    if (!preview) return costs;
    const cells = this.optionsByCell();
    for (const supplier of preview.coverage) {
      if (supplier.missingPrice.length || supplier.insufficientAvailability.length) continue;
      const indicative = supplier.unconfirmedAvailability.length > 0;
      const options = preview.rows.flatMap(row => {
        const option = cells.get(this.cellKey(row.materialId, supplier.retailerId))?.find(item =>
          item.availability === 'Available' || (indicative && item.availability === 'Availability Unconfirmed'));
        return option ? [option] : [];
      });
      if (options.length !== preview.rows.length) continue;
      let cents = 0n;
      for (const option of options) {
        const [whole, fraction = ''] = option.materialCost.split('.');
        cents += BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'));
      }
      costs.set(supplier.retailerId, `${cents / 100n}.${String(cents % 100n).padStart(2, '0')}`);
    }
    return costs;
  });
  readonly applyIds = computed(() => {
    const preview = this.preview();
    const selection = this.selection();
    if (this.method() === 'Manual') return selection.apply;
    if (this.method() === 'CheapestCompleteList') {
      return new Set(preview?.completeRetailerId ? preview.rows.map(row => row.materialId) : []);
    }
    return new Set(preview?.rows.filter(row => row.proposed?.availability === 'Available'
      && !selection.excluded.has(row.materialId) && !selection.remove.has(row.materialId)
      && !this.matchesAllocation(row.current, row.proposed)).map(row => row.materialId));
  });
  readonly deliveryLists = computed(() => {
    const preview = this.preview();
    const suppliers = new Map<string, string>();
    for (const row of preview?.rows ?? []) {
      if (this.applyIds().has(row.materialId) && row.proposed?.availability === 'Available') {
        suppliers.set(row.proposed.retailerId, row.proposed.retailerName);
      }
    }
    return [...suppliers].map(([retailerId, name]) => {
      const current = preview?.before.find(list => list.retailerId === retailerId && !list.hasPlacedOrder);
      return {
        retailerId, name, id: current?.id ?? null,
        key: current?.id ?? `new/${retailerId}`, savedCost: current?.deliveryCost ?? ''
      };
    });
  });
  readonly invalidDelivery = computed(() => this.deliveryLists().some(list =>
    parseEuroInput(this.delivery().get(list.key) ?? list.savedCost) === undefined));
  private readonly reviewRequest = computed<PurchasePreviewRequest | null>(() => {
    const request = this.comparisonRequest();
    const preview = this.preview();
    if (!request || !preview || !this.comparisonReady() || this.invalidDelivery()) return null;
    const delivery: PurchaseDelivery[] = [];
    for (const list of this.deliveryLists()) {
      const draft = this.delivery().get(list.key);
      if (draft === undefined) continue;
      const amount = parseEuroInput(draft);
      if (amount !== undefined) delivery.push({ retailerId: list.retailerId, listId: list.id, amount });
    }
    return {
      ...request, delivery,
      applyMaterialIds: preview.rows.filter(row => this.applyIds().has(row.materialId)).map(row => row.materialId),
      removeMaterialIds: preview.rows.filter(row => !!row.current && this.selection().remove.has(row.materialId)).map(row => row.materialId)
    };
  });
  readonly canOpenReview = computed(() => {
    const request = this.reviewRequest();
    return !!request && (request.applyMaterialIds.length > 0 || request.removeMaterialIds.length > 0);
  });
  readonly reviewResult = computed(() => this.reviewed()?.result ?? null);
  readonly reviewReady = computed(() => {
    const review = this.reviewed();
    return !!review && review.request === this.reviewRequest() && !this.reviewError() && !this.needsSync();
  });
  readonly quoteDirty = computed(() => {
    const edit = this.editor();
    if (!edit) return false;
    const initial = this.quoteValues(edit.material, edit.retailer, edit.original);
    return edit.price !== initial.price || edit.quantity !== initial.quantity || edit.code !== initial.code
      || edit.size !== initial.size || edit.whole !== initial.whole;
  });

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      clearTimeout(this.searchTimer);
      this.searchRevision++;
    });
    effect(onCleanup => {
      const request = this.comparisonRequest();
      this.comparisonRetry();
      if (!this.active() || !request || untracked(() => this.comparison()?.request === request)) return;
      this.comparisonError.set('');
      let pending = true;
      onCleanup(() => { pending = false; });
      const { siteId, proposalId } = this.plan().summary;
      void this.service.preview(siteId, proposalId, request).then(result => {
        if (pending && this.comparisonRequest() === request) this.comparison.set({ request, result });
      }).catch(async (error: unknown) => {
        if (!pending || this.comparisonRequest() !== request) return;
        if (await this.refreshChangedVersion(error, request)) return;
        if (pending && this.comparisonRequest() === request) {
          this.comparisonError.set(getOfferError(error, 'Supplier comparison could not be updated.'));
        }
      });
    });
    effect(onCleanup => {
      const request = this.reviewRequest();
      this.reviewRetry();
      if (!this.reviewOpen() || this.needsSync() || !request) return;
      this.reviewError.set('');
      let pending = true;
      onCleanup(() => { pending = false; });
      const { siteId, proposalId } = this.plan().summary;
      void this.service.preview(siteId, proposalId, request).then(result => {
        if (!pending || this.reviewRequest() !== request || !this.reviewOpen() || this.needsSync()) return;
        const lastReview = this.reviewed();
        const previous = this.staleReview()
          ?? (lastReview && lastReview.request.version !== request.version ? lastReview : null);
        if (previous) {
          this.reviewChanges.set(this.describeChanges(previous.result, result));
          this.staleReview.set(null);
        }
        this.reviewed.set({ request, result });
      }).catch(async (error: unknown) => {
        if (!pending || this.reviewRequest() !== request) return;
        if (await this.refreshChangedVersion(error, request)) {
          if (this.reviewOpen()) {
            this.reviewChanges.set(['The Work Plan changed. Check the refreshed purchase review before confirming.']);
          }
          return;
        }
        if (pending && this.reviewRequest() === request) {
          this.reviewError.set(getOfferError(error, 'Purchase lists could not be reviewed.'));
        }
      });
    });
  }

  private async refreshChangedVersion(error: unknown, request: PurchasePreviewRequest): Promise<boolean> {
    if (!(error instanceof HttpErrorResponse) || error.status !== 409) return false;
    const { siteId, proposalId } = this.plan().summary;
    try {
      const latest = await this.service.reloadAdminPlan(siteId, proposalId);
      return request.version !== latest.version;
    } catch {
      return false;
    }
  }

  async retryComparison(): Promise<void> {
    this.comparison.set(null);
    this.comparisonError.set('');
    try {
      await this.service.refresh();
    } finally {
      this.comparisonRetry.update(value => value + 1);
    }
  }

  retryReview(): void {
    this.reviewed.set(null);
    this.reviewRetry.update(value => value + 1);
  }

  changeMethod(method: ComparisonMethod): void {
    this.method.set(method);
    this.feedback.set('');
  }

  choose(option: PurchaseOption): void {
    this.editSelection(selection => ({
      ...selection,
      choices: new Map(selection.choices).set(option.materialId, this.asChoice(option)),
      apply: this.withId(selection.apply, option.materialId, true),
      remove: this.withId(selection.remove, option.materialId, false),
      excluded: this.withId(selection.excluded, option.materialId, false)
    }));
  }

  useRecommendation(materialId: string): void {
    this.editSelection(selection => {
      const choices = new Map(selection.choices);
      choices.delete(materialId);
      return { ...selection, choices };
    });
  }

  include(materialId: string, checked: boolean): void {
    this.editSelection(selection => ({
      ...selection,
      apply: this.withId(selection.apply, materialId, checked),
      excluded: this.withId(selection.excluded, materialId, !checked),
      remove: checked ? this.withId(selection.remove, materialId, false) : selection.remove
    }));
  }

  remove(materialId: string, checked: boolean): void {
    this.editSelection(selection => ({
      ...selection,
      apply: checked ? this.withId(selection.apply, materialId, false) : selection.apply,
      remove: this.withId(selection.remove, materialId, checked),
      excluded: this.withId(selection.excluded, materialId, checked)
    }));
  }

  private editSelection(change: (selection: Selection) => Selection): void {
    this.selections.update(selections => new Map(selections).set(this.method(), change(this.selection())));
  }

  private withId(values: ReadonlySet<string>, id: string, enabled: boolean): ReadonlySet<string> {
    const next = new Set(values);
    if (enabled) next.add(id);
    else next.delete(id);
    return next;
  }

  toggleColumn(id: string, visible: boolean): void {
    this.hidden.update(hidden => this.withId(hidden, id, !visible));
  }

  searchSuppliers(value: string | DashboardRetailerLookup): void {
    if (typeof value !== 'string') return;
    this.retailerSearch.set(value);
    this.retailerResults.set([]);
    this.retailerError.set('');
    clearTimeout(this.searchTimer);
    const revision = ++this.searchRevision;
    const term = value.trim();
    this.retailerSearching.set(!!term);
    if (!term) return;
    this.searchTimer = setTimeout(async () => {
      try {
        const results = await this.retailers.searchRetailers(term);
        if (revision === this.searchRevision) this.retailerResults.set(results);
      } catch (error) {
        if (revision === this.searchRevision) this.retailerError.set(getOfferError(error, 'Suppliers could not be loaded.'));
      } finally {
        if (revision === this.searchRevision) this.retailerSearching.set(false);
      }
    }, 250);
  }

  addSupplier(retailer: DashboardRetailerLookup): void {
    this.addedRetailers.update(retailers => new Map(retailers).set(retailer.id, retailer.displayName));
    this.toggleColumn(retailer.id, true);
    this.searchSuppliers('');
  }

  readonly supplierLabel = (value: string | DashboardRetailerLookup | null): string =>
    typeof value === 'string' ? value : value?.displayName ?? '';

  editQuote(material: WorkMaterial, retailer: Supplier, option: PurchaseOption | null = null): void {
    this.editorError.set('');
    this.editor.set(this.quoteValues(material, retailer, option));
  }

  quoteUnits(material: WorkMaterial): readonly string[] {
    if (!material.productId) return [material.unit];
    if (material.packageSize === null) return ['item', 'package'];
    if (material.packageUnit === 'piece') return ['package', 'item'];
    return material.packageUnit === 'm' ? ['package', 'm'] : ['package'];
  }

  private quoteValues(material: WorkMaterial, retailer: Supplier, option: PurchaseOption | null): QuoteEdit {
    const code = option?.unit.code ?? this.quoteUnits(material)[0];
    return {
      material, retailer, original: option, code, price: option?.unitPrice ?? '',
      quantity: option?.verifiedQuantity?.toString() ?? '',
      size: (option?.unit.packageSize ?? (code === 'package' ? material.packageSize : null))?.toString() ?? '',
      whole: option?.unit.whole ?? true
    };
  }

  updateQuote(patch: Partial<Pick<QuoteEdit, 'code' | 'price' | 'quantity' | 'size' | 'whole'>>): void {
    this.editor.update(edit => {
      if (!edit) return null;
      const unitChanged = (patch.code !== undefined && patch.code !== edit.code)
        || (patch.size !== undefined && patch.size !== edit.size)
        || (patch.whole !== undefined && patch.whole !== edit.whole);
      return { ...edit, ...(unitChanged ? { quantity: '' } : {}), ...patch };
    });
  }

  changeQuoteUnit(code: string): void {
    const edit = this.editor();
    if (!edit) return;
    this.updateQuote({ code, size: code === 'package' ? edit.material.packageSize?.toString() ?? '' : '', whole: true });
  }

  async saveQuote(): Promise<void> {
    const edit = this.editor();
    if (!edit || this.quoteSaving()) return;
    const price = parseEuroInput(edit.price);
    const quantity = this.readQuantity(edit.quantity);
    const isPackage = !!edit.material.productId && edit.code === 'package';
    const size = isPackage ? this.readQuantity(edit.size) : null;
    const basis = isPackage ? edit.material.packageUnit ?? 'piece' : null;
    if (!price || price === '0.00' || quantity === undefined) {
      this.editorError.set('Enter a positive EUR price and a valid verified quantity, or leave quantity blank.');
      return;
    }
    if (isPackage && (!size || (basis === 'piece' && !Number.isInteger(size)))) {
      this.editorError.set('Enter the quantity per package. Packages measured in pieces require a whole piece count.');
      return;
    }
    const unit: PurchaseUnit = {
      code: edit.code, packageSize: size ?? null, packageUnit: basis,
      whole: edit.material.productId && edit.code !== 'm' ? true : edit.whole
    };
    const manualPrice = edit.original?.observationId && this.key(edit.original) === this.key({
      materialId: edit.material.id, retailerId: edit.retailer.id, unit
    }) && parseEuroInput(edit.original.unitPrice) === price ? null : price;
    const entry: PurchaseEvidence = { materialId: edit.material.id, retailerId: edit.retailer.id, unit, quotePrice: manualPrice, verifiedQuantity: quantity };
    const original = edit.original;
    const nextEvidence = new Map(this.evidence());
    if (original && this.key(original) !== this.key(entry)) nextEvidence.delete(this.key(original));
    nextEvidence.set(this.key(entry), entry);
    const nextSelections = new Map(this.selections());
    if (original && this.key(original) !== this.key(entry)) {
      for (const [method, selection] of nextSelections) {
        const choice = selection.choices.get(entry.materialId);
        if (choice && this.key(choice) === this.key(original)) {
          nextSelections.set(method, { ...selection, choices: new Map(selection.choices).set(entry.materialId, this.asChoice(entry)) });
        }
      }
    }

    const current = this.comparisonRequest();
    const materialIds = new Set(this.remaining().map(material => material.id));
    if (!current || !materialIds.has(entry.materialId)) {
      this.editorError.set('This material has no remaining quantity to purchase.');
      return;
    }
    const candidate: PurchasePreviewRequest = {
      ...current,
      choices: [...(nextSelections.get(this.method()) ?? emptySelection).choices.values()]
        .filter(item => materialIds.has(item.materialId)),
      evidence: [...nextEvidence.values()].filter(item => materialIds.has(item.materialId))
    };
    this.quoteSaving.set(true);
    this.editorError.set('');
    const { siteId, proposalId } = this.plan().summary;
    try {
      const result = await this.service.preview(siteId, proposalId, candidate);
      if (this.plan().version !== candidate.version
        || !result.rows.some(row => row.options.some(option => this.key(option) === this.key(entry)))) {
        this.editorError.set('This offer could not be applied to the latest comparison. Review the purchase unit and quantity.');
        return;
      }
      this.evidence.set(nextEvidence);
      this.selections.set(nextSelections);
      const request = this.comparisonRequest();
      if (request) this.comparison.set({ request, result });
      this.comparisonError.set('');
      this.editor.set(null);
    } catch (error) {
      this.editorError.set(getOfferError(error, 'The supplier offer could not be saved. Your entries are still in the editor.'));
      if (error instanceof HttpErrorResponse && error.status === 409) await this.service.refresh();
    } finally {
      this.quoteSaving.set(false);
    }
  }

  private readQuantity(input: string): number | null | undefined {
    const value = input.trim().replace(',', '.');
    if (!value) return null;
    if (!/^\d{0,20}(?:\.\d{1,8})?$/.test(value)) return undefined;
    const amount = Number(value);
    return amount < 1e20 ? amount : undefined;
  }

  openReview(): void {
    if (!this.canOpenReview()) return;
    this.reviewed.set(null);
    this.reviewChanges.set([]);
    this.reviewOpen.set(true);
  }

  closeReview(): void {
    this.reviewOpen.set(false);
    this.staleReview.set(null);
    this.needsSync.set(null);
  }

  setDelivery(key: string, value: string): void {
    this.delivery.update(costs => new Map(costs).set(key, value));
  }

  deliveryValue(key: string, savedCost: string): string {
    return this.delivery().get(key) ?? savedCost;
  }

  async confirm(): Promise<void> {
    const review = this.reviewed();
    if (!review?.result.canConfirm || !this.reviewReady() || this.busy()) return;
    const { siteId, proposalId } = this.plan().summary;
    this.busy.set(true);
    try {
      await this.service.confirm(siteId, proposalId, review.request, review.result.previewToken);
    } catch (error) {
      if (error instanceof HttpErrorResponse && error.status > 0 && error.status < 500 && error.status !== 409) {
        this.reviewError.set(getOfferError(error, 'The purchase lists could not be confirmed.'));
      } else {
        this.needsSync.set(review);
        await this.syncReview();
      }
      this.busy.set(false);
      return;
    }
    await this.finishPurchase();
  }

  async syncReview(): Promise<void> {
    const previous = this.needsSync();
    if (!previous) return;
    this.busy.set(true);
    const { siteId, proposalId } = this.plan().summary;
    try {
      const current = await this.service.reloadAdminPlan(siteId, proposalId);
      if (current.version !== previous.request.version && this.containsConfirmedChanges(current.lists ?? [], previous.result)) {
        await this.finishPurchase('The reviewed changes are present in the saved purchase lists.');
      } else {
        this.staleReview.set(previous);
        this.reviewChanges.set(['The previous review expired. Check the refreshed changes before confirming.']);
        this.reviewed.set(null);
        this.comparison.set(null);
        this.comparisonRetry.update(value => value + 1);
        this.needsSync.set(null);
      }
    } catch {
      this.reviewError.set('The server status could not be checked. Check it again before confirming.');
    } finally {
      this.busy.set(false);
    }
  }

  private async finishPurchase(message = 'Selected purchase lists saved.'): Promise<void> {
    this.closeReview();
    this.delivery.set(new Map());
    this.editSelection(selection => ({ ...selection, apply: new Set(), remove: new Set() }));
    this.comparison.set(null);
    this.comparisonRetry.update(value => value + 1);
    this.feedback.set(message);
    try {
      await this.service.refresh();
    } finally {
      this.busy.set(false);
    }
  }

  private containsConfirmedChanges(lists: readonly PurchaseList[], preview: PurchasePreview): boolean {
    const allRows = lists.flatMap(list => list.rows);
    return preview.rows.filter(row => row.action !== 'Keep').every(row => {
      if (row.action === 'Remove') return !allRows.some(item => item.id === row.current?.id);
      const proposed = row.proposed;
      const expected = preview.after.find(list => !list.hasPlacedOrder && list.retailerId === proposed?.retailerId);
      if (!proposed || !expected) return false;
      const oldLists = new Set(preview.before.map(list => list.id));
      return lists.some(list =>
        (expected.id === newListId ? !oldLists.has(list.id) && list.retailerId === expected.retailerId : list.id === expected.id)
        && this.sameMoney(list.deliveryCost, expected.deliveryCost)
        && list.rows.some(item => item.materialId === row.materialId
          && (!row.current || row.current.id === item.id)
          && this.matchesAllocation(item, proposed) && item.verifiedQuantity === proposed.verifiedQuantity
          && item.observationId === proposed.observationId));
    });
  }

  private describeChanges(before: PurchasePreview, after: PurchasePreview): readonly string[] {
    const previous = new Map(before.rows.filter(row => row.action !== 'Keep').map(row => [row.materialId, row]));
    const current = new Map(after.rows.filter(row => row.action !== 'Keep').map(row => [row.materialId, row]));
    const changes: string[] = [];
    for (const id of new Set([...previous.keys(), ...current.keys()])) {
      const old = previous.get(id);
      const next = current.get(id);
      if (JSON.stringify(old?.proposed) !== JSON.stringify(next?.proposed) || old?.action !== next?.action
        || JSON.stringify(old?.current) !== JSON.stringify(next?.current)) {
        changes.push(`${this.materialName(id)}: ${this.describeChange(old?.action, old?.proposed)} → ${this.describeChange(next?.action, next?.proposed)}.`);
      }
    }
    const oldLists = new Map(before.after.map(list => [this.projectionKey(list), list]));
    const newLists = new Map(after.after.map(list => [this.projectionKey(list), list]));
    for (const key of new Set([...oldLists.keys(), ...newLists.keys()])) {
      const old = oldLists.get(key);
      const next = newLists.get(key);
      if (!old || !next || !this.sameMoney(old.deliveryCost, next.deliveryCost)) {
        const name = (next ?? old)?.retailerName;
        const previousCost = !old ? 'No list' : old.deliveryCost === null ? 'Unknown' : this.money(old.deliveryCost);
        const nextCost = !next ? 'No list' : next.deliveryCost === null ? 'Unknown' : this.money(next.deliveryCost);
        changes.push(`${name} delivery: ${previousCost} → ${nextCost}.`);
      }
    }
    if (JSON.stringify(before.afterTotals) !== JSON.stringify(after.afterTotals)) {
      changes.push(`Materials ${this.money(before.afterTotals.materialCost)} → ${this.money(after.afterTotals.materialCost)}. Known delivery ${this.money(before.afterTotals.knownDelivery)} → ${this.money(after.afterTotals.knownDelivery)}.`);
    }
    if (!changes.length) changes.push('The selected allocations are unchanged in the refreshed review.');
    return changes;
  }

  private projectionKey(list: PurchaseList): string {
    return list.id === newListId ? `new/${list.retailerId}` : list.id;
  }

  private describeChange(action?: string, option?: PurchaseOption | null): string {
    if (action === 'Remove') return 'remove allocation';
    if (!action) return 'outside this review';
    return option ? `${option.retailerName}, ${option.quantity} ${this.unitLabel(option.unit)}, ${this.money(option.materialCost)}, ${option.availability}` : 'offer unavailable';
  }

  async advance(row: PurchaseRow, status: PurchaseStatus): Promise<void> {
    if (this.busy()) return;
    const { summary, version } = this.plan();
    this.error.set('');
    this.feedback.set('');
    this.busy.set(true);
    try {
      await this.service.advance(summary.siteId, summary.proposalId, version, row.id, status);
      await this.service.refresh();
      this.feedback.set(`Purchase row marked ${status}.`);
    } catch (error) {
      this.error.set(getOfferError(error, 'The purchase status could not be updated.'));
      if (error instanceof HttpErrorResponse && error.status === 409) await this.service.refresh();
    } finally {
      this.busy.set(false);
    }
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

  cellKey(materialId: string, retailerId: string): string {
    return `${materialId}/${retailerId}`;
  }

  key(choice: PurchaseChoice): string {
    const unit = choice.unit;
    return JSON.stringify([choice.materialId, choice.retailerId, unit.code, unit.packageSize, unit.packageUnit, unit.whole]);
  }

  private asChoice(option: PurchaseChoice): PurchaseChoice {
    return { materialId: option.materialId, retailerId: option.retailerId, unit: option.unit };
  }

  private matchesAllocation(row: PurchaseRow | null, option: PurchaseOption): boolean {
    return !!row && row.retailerId === option.retailerId && row.unit === option.unit.code
      && row.packageSize === option.unit.packageSize && row.packageUnit === option.unit.packageUnit
      && row.wholeUnits === option.unit.whole && row.quantity === option.quantity
      && this.sameMoney(row.unitPrice, option.unitPrice) && this.sameMoney(row.materialCost, option.materialCost);
  }

  private sameMoney(first: string | null, second: string | null): boolean {
    return first === second || (first !== null && second !== null && this.money(first) === this.money(second));
  }
}
