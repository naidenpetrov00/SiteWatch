import { DecimalPipe, DOCUMENT } from '@angular/common';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  Injector,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
  viewChild
} from '@angular/core';
import {
  AbstractControl,
  FormBuilder,
  ReactiveFormsModule,
  ValidationErrors,
  ValidatorFn,
  Validators
} from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatDialog } from '@angular/material/dialog';
import { debounceTime, distinctUntilChanged, firstValueFrom } from 'rxjs';
import { formatExactEuro, parseEuroInput } from '../../../../shared/purchasing/exact-euro';

import { DashboardRetailerLookup } from '../../../retailers/models/dashboard-retailer.models';
import { DashboardRetailersService } from '../../../retailers/services/dashboard-retailers.service';
import { RetailerListingDialogComponent } from '../../../retailer-listings/components/retailer-listing-dialog/retailer-listing-dialog.component';
import { RetailerPriceHistoryDialogComponent } from '../../../retailer-listings/components/retailer-price-history-dialog/retailer-price-history-dialog.component';
import {
  RetailerListing,
  RetailerListingDialogData,
  RetailerPriceHistoryDialogData
} from '../../../retailer-listings/models/retailer-listing.models';
import {
  RetailerListingsService,
  getRetailerListingError
} from '../../../retailer-listings/services/retailer-listings.service';
import {
  OfferActivity,
  OfferPriceBasis,
  OfferOnlinePriceCollectionStartOutcome,
  OfferOnlinePriceCollectionStartResponse,
  OfferPricingProductRow,
  OfferRetailerPriceCell
} from '../../models/offer.models';
import { OffersService } from '../../services/offers.service';
import { getOfferError } from '../../utils/offer-error';
import {
  OfferOnlinePriceCollectionDialogComponent,
  OfferOnlinePriceCollectionDialogData
} from '../offer-online-price-collection-dialog/offer-online-price-collection-dialog.component';
import { isPriceCollectionRunUnfinished } from '../../../retailers/models/retailer-price-collection.models';
import { OfferPricingMatrixActionsComponent } from './offer-pricing-matrix-actions.component';
import { OfferPricingMatrixCollectionRunsComponent } from './offer-pricing-matrix-collection-runs.component';
import { OfferPricingMatrixStatusComponent } from './offer-pricing-matrix-status.component';
import { DraftSupplierComparisonComponent } from './draft-supplier-comparison.component';
import { PriceCellForm } from './offer-pricing-matrix.types';
@Component({
  selector: 'app-offer-pricing-matrix',
  imports: [
    DecimalPipe,
    MatButtonModule,
    OfferPricingMatrixActionsComponent,
    OfferPricingMatrixCollectionRunsComponent,
    OfferPricingMatrixStatusComponent,
    DraftSupplierComparisonComponent,
    ReactiveFormsModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule
  ],
  templateUrl: './offer-pricing-matrix.component.html',
  styleUrl: './offer-pricing-matrix.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class OfferPricingMatrixComponent {
  readonly exactMoney = formatExactEuro;
  readonly offersService = inject(OffersService);
  private readonly retailersService = inject(DashboardRetailersService);
  private readonly retailerListingsService = inject(RetailerListingsService);
  private readonly formBuilder = inject(FormBuilder);
  private readonly destroyRef = inject(DestroyRef);
  private readonly document = inject(DOCUMENT);
  private readonly injector = inject(Injector);
  private readonly dialog = inject(MatDialog);
  private searchRevision = 0;
  private configuredIdentity: string | null = null;
  private observedRuns = new Map<string, { succeededCount: number; unfinished: boolean }>();

  readonly fullWorkspace = input(false);
  readonly offerEditable = input(true);
  readonly activities = input<readonly OfferActivity[]>([]);
  readonly focusTarget = input<string | undefined>();
  readonly focusPricing = output<string>();
  readonly chooseProduct = output<string>();
  readonly clearProduct = output<string>();
  readonly productChanging = input(false);
  readonly comparison = viewChild(DraftSupplierComparisonComponent);
  private focusedTarget?: string;
  readonly missingRequirements = computed(() => this.activities().flatMap(activity =>
    activity.sections.flatMap(section => section.productRequirements.filter(requirement => !requirement.productLine)
      .map(requirement => ({ ...requirement, activityName: activity.name })))));
  readonly siteId = input.required<string>();
  readonly offerId = input.required<string>();
  readonly matrix = computed(() => this.offersService.pricingMatrixQuery.data());
  readonly editable = computed(() => this.offerEditable() && this.matrix()?.status === 'Draft');
  readonly changedRows = input<ReadonlySet<string>>(new Set());
  readonly forms = signal<ReadonlyMap<string, PriceCellForm>>(new Map());
  readonly editingLocations = signal<ReadonlyMap<string, string>>(new Map());
  readonly retailerResults = signal<readonly DashboardRetailerLookup[]>([]);
  readonly retailerSearch = this.formBuilder.control<
    string | DashboardRetailerLookup | null
  >('');
  readonly feedback = signal<string | null>(null);
  readonly error = signal<string | null>(null);
  readonly savingCellKey = signal<string | null>(null);
  readonly cellErrors = signal<ReadonlyMap<string, string>>(new Map());
  readonly collectionOutcomes = signal<readonly OfferOnlinePriceCollectionStartOutcome[]>([]);

  readonly isMutating = computed(
    () =>
      this.offersService.addPricingRetailerMutation.isPending() ||
      this.offersService.removePricingRetailerMutation.isPending() ||
      this.offersService.recordManualPriceMutation.isPending() ||
      this.offersService.selectProductPriceMutation.isPending() ||
      this.offersService.clearProductPriceMutation.isPending() ||
      this.offersService.startOnlinePriceCollectionMutation.isPending()
  );

  constructor() {
    effect(() => {
      const target = this.focusTarget();
      const comparison = this.comparison();
      if (!target || target === this.focusedTarget || !comparison?.rows().length) return;
      afterNextRender(() => {
        if (this.focusTarget() !== target) return;
        const element = this.document.getElementById(target);
        if (element) {
          this.focusedTarget = target;
          element.focus();
        }
      }, { injector: this.injector });
    });
    this.retailerSearch.valueChanges
      .pipe(
        debounceTime(250),
        distinctUntilChanged(),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe((value) => {
        if (typeof value === 'string') {
          void this.searchRetailers(value);
        }
      });

    effect(() => {
      const identity = `${this.siteId()}/${this.offerId()}`;
      const matrix = this.matrix();
      if (this.configuredIdentity !== identity) {
        this.forms.set(new Map());
        this.editingLocations.set(new Map());
        this.cellErrors.set(new Map());
        this.savingCellKey.set(null);
        this.configuredIdentity = identity;
      }
      if (matrix) {
        this.reconcileForms(matrix.products, matrix.status === 'Draft', untracked(this.forms));
      }
    });

    effect(() => {
      const runs = this.offersService.onlinePriceCollectionRunsQuery.data();
      if (!runs) return;
      let pricesChanged = false;
      let availabilityChanged = false;
      const currentIds = new Set<string>();
      for (const run of runs) {
        currentIds.add(run.id);
        const current = {
          succeededCount: run.succeededCount,
          unfinished: isPriceCollectionRunUnfinished(run)
        };
        const previous = this.observedRuns.get(run.id);
        if (
          (previous === undefined && current.succeededCount > 0) ||
          (previous !== undefined && current.succeededCount > previous.succeededCount) ||
          (previous?.unfinished === true && !current.unfinished)
        ) {
          pricesChanged = true;
        }
        if (previous?.unfinished === true && !current.unfinished) {
          availabilityChanged = true;
        }
        this.observedRuns.set(run.id, current);
      }
      for (const runId of this.observedRuns.keys()) {
        if (!currentIds.has(runId)) this.observedRuns.delete(runId);
      }
      if (pricesChanged) {
        void this.offersService.refreshPricesAfterCollection(this.siteId(), this.offerId());
      }
      if (availabilityChanged) {
        void this.offersService.refreshOnlinePriceCollectionOptions();
      }
    });
  }

  async openOnlinePriceCollection(): Promise<void> {
    if (!this.editable() || this.isMutating()) return;
    this.feedback.set(null);
    this.error.set(null);
    const dialogRef = this.dialog.open<
      OfferOnlinePriceCollectionDialogComponent,
      OfferOnlinePriceCollectionDialogData,
      OfferOnlinePriceCollectionStartResponse | null
    >(OfferOnlinePriceCollectionDialogComponent, {
      autoFocus: false,
      restoreFocus: true,
      width: '48rem',
      maxWidth: 'calc(100vw - 2rem)',
      data: { siteId: this.siteId(), offerId: this.offerId() }
    });
    const response = await firstValueFrom(dialogRef.afterClosed());
    if (!response) return;
    this.collectionOutcomes.set(response.outcomes);
    const accepted = response.outcomes.filter(outcome => outcome.run !== null).length;
    const unavailable = response.outcomes.length - accepted;
    this.feedback.set(
      `${accepted} company run(s) queued${unavailable > 0 ? `; ${unavailable} could not start` : ''}. Durable work continues if you leave this page.`
    );
  }

  async onRetailerSelected(retailer: DashboardRetailerLookup): Promise<void> {
    this.searchRevision += 1;
    this.retailerResults.set([]);
    this.retailerSearch.setValue('', { emitEvent: false });
    this.clearFeedback();
    try {
      await this.offersService.addPricingRetailer({
        siteId: this.siteId(),
        offerId: this.offerId(),
        retailerId: retailer.id
      });
      this.feedback.set(`${retailer.displayName} added to the comparison.`);
    } catch (error) {
      this.error.set(getOfferError(error));
    }
  }

  async removeRetailer(retailerId: string, displayName: string): Promise<void> {
    if (!this.editable() || this.isMutating()) return;
    this.clearFeedback();
    try {
      await this.offersService.removePricingRetailer({
        siteId: this.siteId(),
        offerId: this.offerId(),
        retailerId
      });
      this.feedback.set(`${displayName} removed from the comparison.`);
    } catch (error) {
      this.error.set(getOfferError(error));
    }
  }

  async openProductLink(
    row: OfferPricingProductRow,
    cell: OfferRetailerPriceCell
  ): Promise<void> {
    if (!this.canManageProductLink() || this.isMutating()) return;

    this.clearFeedback();
    const key = this.cellKey(row.offerProductLineId, cell.retailerId);
    this.clearCellError(key);
    let listing: RetailerListing | null = null;
    try {
      if (cell.retailerListingId) {
        listing = await this.retailerListingsService.getById(cell.retailerListingId);
      }
    } catch (error) {
      this.cellErrors.update((current) => {
        const next = new Map(current);
        next.set(key, getRetailerListingError(error, 'The retailer listing could not be loaded.'));
        return next;
      });
      return;
    }

    const dialogRef = this.dialog.open<
      RetailerListingDialogComponent,
      RetailerListingDialogData,
      RetailerListing | null
    >(RetailerListingDialogComponent, {
      autoFocus: false,
      restoreFocus: true,
      width: '42rem',
      maxWidth: 'calc(100vw - 2rem)',
      data: {
        listing,
        fixedProduct: {
          id: row.productId,
          numberId: row.productNumberId,
          title: row.title,
          packageQuantity: row.packageQuantity,
          packageUnit: row.packageUnit
        },
        fixedRetailer: {
          id: cell.retailerId,
          displayName: this.retailerName(cell.retailerId)
        },
        metadataOnly: true,
        contextNote: 'This product link is reusable retailer-listing data outside the current offer.'
      }
    });
    const saved = await firstValueFrom(dialogRef.afterClosed());
    if (!saved) return;

    try {
      await this.offersService.refreshPricingAfterListingMetadata(
        this.siteId(),
        this.offerId()
      );
      this.feedback.set(this.productLinkCollectionMessage(row, saved));
    } catch {
      this.feedback.set('Product link saved as reusable retailer-listing data.');
      this.error.set(
        'The saved link could not be refreshed in this offer. Reload the offer before starting collection.'
      );
    }
  }

  startEdit(
    displayRowId: string,
    row: OfferPricingProductRow,
    cell: OfferRetailerPriceCell
  ): void {
    if (!this.canEditCell(cell)) return;
    const key = this.cellKey(row.offerProductLineId, cell.retailerId);
    this.clearCellError(key);
    this.editingLocations.update((current) => {
      const next = new Map(current);
      next.set(key, displayRowId);
      return next;
    });
  }

  cancelEdit(
    _displayRowId: string,
    row: OfferPricingProductRow,
    cell: OfferRetailerPriceCell
  ): void {
    const key = this.cellKey(row.offerProductLineId, cell.retailerId);
    this.clearCellError(key);
    this.resetForm(this.formFor(row, cell), row, cell, this.editable());
    this.editingLocations.update((current) => {
      const next = new Map(current);
      next.delete(key);
      return next;
    });
  }

  async savePrice(
    _displayRowId: string,
    row: OfferPricingProductRow,
    cell: OfferRetailerPriceCell
  ): Promise<void> {
    const form = this.formFor(row, cell);
    const amount = parseEuroInput(form.controls.amount.value);
    if (!this.canEditCell(cell) || form.invalid || this.isMutating() || !amount) {
      form.markAllAsTouched();
      return;
    }

    this.clearFeedback();
    const key = this.cellKey(row.offerProductLineId, cell.retailerId);
    this.clearCellError(key);
    this.savingCellKey.set(key);
    const value = form.getRawValue();
    try {
      const savedCell = await this.offersService.recordManualPrice({
        siteId: this.siteId(),
        offerId: this.offerId(),
        offerProductLineId: row.offerProductLineId,
        productId: row.productId,
        retailerId: cell.retailerId,
        amount,
        basis: value.basis,
        productUrl: normalizeOptional(value.productUrl),
        retailerProductCode: normalizeOptional(value.retailerProductCode)
      });
      this.resetForm(form, row, savedCell, this.editable());
      this.editingLocations.update((current) => {
        const next = new Map(current);
        next.delete(key);
        return next;
      });
      this.feedback.set('Retailer price saved.');
    } catch (error) {
      this.cellErrors.update((current) => {
        const next = new Map(current);
        next.set(key, getOfferError(error));
        return next;
      });
    } finally {
      if (this.savingCellKey() === key) this.savingCellKey.set(null);
    }
  }

  async clearSelection(row: OfferPricingProductRow): Promise<void> {
    if (!this.editable() || !row.selectedPrice || this.isMutating()) return;
    this.clearFeedback();
    try {
      await this.offersService.clearProductPrice({
        siteId: this.siteId(),
        offerId: this.offerId(),
        offerProductLineId: row.offerProductLineId
      });
      this.feedback.set('Selected price cleared.');
    } catch (error) {
      this.error.set(getOfferError(error));
    }
  }

  formFor(
    row: OfferPricingProductRow,
    cell: OfferRetailerPriceCell
  ): PriceCellForm {
    const form = this.forms().get(this.cellKey(row.offerProductLineId, cell.retailerId));
    if (!form) throw new Error('Missing Offer pricing cell form.');
    return form;
  }

  openHistory(row: OfferPricingProductRow, cell: OfferRetailerPriceCell): void {
    this.dialog.open<
      RetailerPriceHistoryDialogComponent,
      RetailerPriceHistoryDialogData
    >(RetailerPriceHistoryDialogComponent, {
      autoFocus: false,
      restoreFocus: true,
      ariaLabel: `${this.retailerName(cell.retailerId)} price history for ${row.title}`,
      width: '42rem',
      maxWidth: 'calc(100vw - 2rem)',
      data: {
        productId: row.productId,
        productLabel: `#${row.productNumberId} · ${row.title}`,
        retailerId: cell.retailerId,
        retailerName: this.retailerName(cell.retailerId)
      }
    });
  }

  hasUnsavedEdits(): boolean {
    return [...this.forms().values()].some(form => form.dirty);
  }

  isEditingQuote(line: OfferPricingProductRow, cell: OfferRetailerPriceCell): boolean {
    return this.editingLocations().has(this.cellKey(line.offerProductLineId, cell.retailerId));
  }

  lineFor(id: string): OfferPricingProductRow | undefined {
    return this.matrix()?.products.find(row => row.offerProductLineId === id);
  }

  quoteCell(id: string, retailerId: string): OfferRetailerPriceCell | undefined {
    return this.lineFor(id)?.retailerPrices.find(cell => cell.retailerId === retailerId);
  }

  async saveEdits(): Promise<boolean> {
    for (const row of this.matrix()?.products ?? []) {
      for (const cell of row.retailerPrices) {
        const key = this.cellKey(row.offerProductLineId, cell.retailerId);
        if (!this.forms().get(key)?.dirty) continue;
        await this.savePrice(this.editingLocations().get(key) ?? '', row, cell);
        if (this.forms().get(key)?.dirty) return false;
      }
    }
    return !this.hasUnsavedEdits();
  }

  discardEdits(): void {
    this.editingLocations.set(new Map());
    this.cellErrors.set(new Map());
    this.reconcileForms(this.matrix()?.products ?? [], this.editable(), new Map());
  }

  canEditCell(cell: OfferRetailerPriceCell): boolean {
    return (
      this.editable() &&
      cell.retailerListingIsActive !== false &&
      this.matrix()?.retailers.find(
        (retailer) => retailer.retailerId === cell.retailerId
      )?.isActive !== false
    );
  }

  canManageProductLink(): boolean {
    return this.editable();
  }

  canRemoveRetailer(retailerId: string): boolean {
    return !(this.matrix()?.products.some(
      (row) => row.selectedPrice?.retailerId === retailerId
    ) ?? false);
  }

  allowedBases(row: OfferPricingProductRow): readonly OfferPriceBasis[] {
    if (row.packageQuantity === null || row.packageUnit === null) return ['item'];
    return row.packageUnit === 'piece' ? ['item', 'package'] : ['package'];
  }

  retailerName(retailerId: string): string {
    return this.matrix()?.retailers.find((item) => item.retailerId === retailerId)
      ?.displayName ?? 'Retailer';
  }

  private productLinkCollectionMessage(
    row: OfferPricingProductRow,
    listing: RetailerListing
  ): string {
    const company = this.offersService.onlinePriceCollectionOptionsQuery.data()
      ?.companies.find((option) =>
        option.retailers.some((retailer) => retailer.retailerId === listing.retailerId)
      );
    const exclusion = company?.exclusions.find((item) =>
      item.productId === row.productId && item.retailerId === listing.retailerId
    );
    const prefix = 'Product link saved as reusable retailer-listing data.';
    if (!company) {
      return `${prefix} Collection readiness is not available for this retailer company.`;
    }

    const companyBlocker = company.canStart
      ? null
      : this.collectionBlockerMessage(company.blockingCodes)
        ?? 'the retailer company is not currently available for collection.';
    if (exclusion) {
      return companyBlocker
        ? `${prefix} This product/retailer pair is not collectable: ${exclusion.message} ${companyBlocker}`
        : `${prefix} This product/retailer pair is not collectable: ${exclusion.message}`;
    }
    if (companyBlocker) {
      return `${prefix} The link is eligible, but collection is temporarily blocked: ${companyBlocker}`;
    }
    return `${prefix} The link is currently ready for online collection.`;
  }

  private collectionBlockerMessage(blockingCodes: readonly string[]): string | null {
    if (blockingCodes.includes('missingActivePublishedProfile')) {
      return 'the retailer company has no active published extraction profile.';
    }
    if (blockingCodes.includes('unfinishedCompanyRun')) {
      return 'another collection run for the retailer company is still queued or running.';
    }
    if (blockingCodes.includes('noCollectableListings')) {
      return 'the retailer company has no collectable listings.';
    }
    return blockingCodes.length > 0
      ? 'the retailer company is not currently available for collection.'
      : null;
  }

  private reconcileForms(
    rows: readonly OfferPricingProductRow[],
    editable: boolean,
    existing: ReadonlyMap<string, PriceCellForm>
  ): void {
    const next = new Map<string, PriceCellForm>();
    for (const row of rows) {
      for (const cell of row.retailerPrices) {
        const key = this.cellKey(row.offerProductLineId, cell.retailerId);
        const cellEditable = editable && this.canEditCell(cell);
        const form = existing.get(key) ?? this.createForm(row, cell, cellEditable);
        if (!editable || !form.dirty) this.resetForm(form, row, cell, cellEditable);
        else if (cellEditable) form.enable({ emitEvent: false });
        else form.disable({ emitEvent: false });
        next.set(key, form);
      }
    }
    this.forms.set(next);
  }

  private createForm(
    row: OfferPricingProductRow,
    cell: OfferRetailerPriceCell,
    editable: boolean
  ): PriceCellForm {
    const form = this.formBuilder.group({
      amount: this.formBuilder.nonNullable.control(cell.exactLatestAmount ?? cell.latestObservation?.amount.toString() ?? '', [
        positiveEuroAmount()
      ]),
      basis: this.formBuilder.nonNullable.control<OfferPriceBasis>(
        cell.latestObservation?.basis ?? this.allowedBases(row)[0],
        [Validators.required]
      ),
      productUrl: this.formBuilder.nonNullable.control(cell.productUrl ?? '', [
        Validators.maxLength(2048),
        optionalHttpUrl()
      ]),
      retailerProductCode: this.formBuilder.nonNullable.control(
        cell.retailerProductCode ?? '',
        [Validators.maxLength(100)]
      )
    });
    if (!editable) form.disable({ emitEvent: false });
    return form;
  }

  private resetForm(
    form: PriceCellForm,
    row: OfferPricingProductRow,
    cell: OfferRetailerPriceCell,
    editable: boolean
  ): void {
    const allowed = this.allowedBases(row);
    const currentBasis = cell.latestObservation?.basis;
    form.reset(
      {
        amount: cell.exactLatestAmount ?? cell.latestObservation?.amount.toString() ?? '',
        basis: currentBasis && allowed.includes(currentBasis) ? currentBasis : allowed[0],
        productUrl: cell.productUrl ?? '',
        retailerProductCode: cell.retailerProductCode ?? ''
      },
      { emitEvent: false }
    );
    if (editable) form.enable({ emitEvent: false });
    else form.disable({ emitEvent: false });
  }

  private async searchRetailers(rawSearchTerm: string): Promise<void> {
    const searchTerm = rawSearchTerm.trim();
    const revision = ++this.searchRevision;
    this.retailerResults.set([]);
    if (!searchTerm) return;
    try {
      const retailers = await this.retailersService.searchRetailers(searchTerm);
      if (revision !== this.searchRevision) return;
      const selectedIds = new Set(
        this.matrix()?.retailers.map((retailer) => retailer.retailerId) ?? []
      );
      this.retailerResults.set(
        retailers.filter((retailer) => !selectedIds.has(retailer.id))
      );
    } catch {
      if (revision === this.searchRevision) this.retailerResults.set([]);
    }
  }

  cellKey(lineId: string, retailerId: string): string {
    return `${lineId}/${retailerId}`;
  }

  private clearCellError(key: string): void {
    if (!this.cellErrors().has(key)) return;
    this.cellErrors.update((current) => {
      const next = new Map(current);
      next.delete(key);
      return next;
    });
  }

  private clearFeedback(): void {
    this.feedback.set(null);
    this.error.set(null);
  }
}

function normalizeOptional(value: string): string | null {
  const normalized = value.trim();
  return normalized ? normalized : null;
}

function positiveEuroAmount(): ValidatorFn {
  return (control: AbstractControl): ValidationErrors | null => {
    const amount = parseEuroInput(String(control.value ?? ''));
    return amount && amount !== '0.00' ? null : { decimalScale: true };
  };
}

function optionalHttpUrl(): ValidatorFn {
  return (control: AbstractControl): ValidationErrors | null => {
    const value = String(control.value ?? '').trim();
    if (!value) return null;
    try {
      const url = new URL(value);
      return (url.protocol === 'http:' || url.protocol === 'https:') &&
        !url.username &&
        !url.password &&
        !url.hash
        ? null
        : { productUrl: true };
    } catch {
      return { productUrl: true };
    }
  };
}
