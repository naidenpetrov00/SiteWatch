import { HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, computed, DestroyRef, effect, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { FormBuilder, FormControl, ReactiveFormsModule } from '@angular/forms';
import { MatAutocompleteModule } from '@angular/material/autocomplete';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatDialog, MatDialogModule } from '@angular/material/dialog';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { injectQuery } from '@tanstack/angular-query-experimental';
import { map, merge, of, startWith, switchMap, timer } from 'rxjs';

import { AddPersonDialogComponent } from '../../persons/components/add-person-dialog/add-person-dialog.component';
import { AddPersonSupplierData } from '../../persons/components/add-person-dialog/add-person-dialog.types';
import { DashboardPersonLookup } from '../../persons/models/dashboard-person-lookup.model';
import { DashboardPersonsService } from '../../persons/services/dashboard-persons.service';
import { InvoiceDraftPdfComponent } from '../components/invoice-draft-pdf.component';
import { INVOICE_EXTRACTION_STATUS, InvoiceDraftDetails, isExtractionActive } from '../models/invoice-draft.model';
import { InvoiceDraftsService } from '../services/invoice-drafts.service';
import {
  createInvoiceReviewForm, createInvoiceReviewLine, fillInvoiceReviewForm, fillPristineInvoiceReviewSupplier,
  invoiceReviewAmountDifferences, toInvoiceApprovalRequest
} from '../utils/invoice-draft-review.form';

interface ApprovalValidationError {
  field?: string;
  message?: string;
}

const EMPTY_SUPPLIERS: readonly DashboardPersonLookup[] = [];

@Component({
  selector: 'app-invoice-draft-review-page',
  imports: [
    InvoiceDraftPdfComponent, MatAutocompleteModule, MatButtonModule, MatButtonToggleModule,
    MatDialogModule, ReactiveFormsModule, RouterLink
  ],
  templateUrl: './invoice-draft-review.page.html',
  styleUrl: './invoice-draft-review.page.css',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class InvoiceDraftReviewPage {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly builder = inject(FormBuilder);
  private readonly dialog = inject(MatDialog);
  private readonly drafts = inject(InvoiceDraftsService);
  private readonly persons = inject(DashboardPersonsService);
  protected readonly invoiceId = this.route.snapshot.paramMap.get('invoiceId') ?? '';
  protected readonly pane = signal<'document' | 'details'>('document');
  protected readonly saving = signal(false);
  protected readonly conflict = signal(false);
  protected readonly submitError = signal('');
  protected readonly fieldErrors = signal<readonly ApprovalValidationError[]>([]);
  protected readonly supplierSearch = new FormControl<string | DashboardPersonLookup>('', { nonNullable: true });
  protected readonly form = createInvoiceReviewForm(this.builder);
  private readonly addingSupplier = signal(false);
  private readonly selectedSupplier = signal<DashboardPersonLookup | null>(null);
  private readonly serverRequiresConfirmation = signal(false);
  private appliedDraft?: InvoiceDraftDetails;
  private supplierEdited = false;
  private automaticSupplierEik = '';

  protected readonly draftQuery = injectQuery<InvoiceDraftDetails>(() => ({
    queryKey: ['invoices', 'draft', this.invoiceId],
    queryFn: () => this.drafts.get(this.invoiceId),
    refetchInterval: (query) => isExtractionActive(query.state.data?.extractionStatus) && !this.saving()
      && !this.conflict() ? 10_000 : false,
    refetchOnWindowFocus: false,
    retry: false
  }));
  protected readonly status = computed(() => {
    const extractionStatus = this.draftQuery.data()?.extractionStatus;
    return extractionStatus ? INVOICE_EXTRACTION_STATUS[extractionStatus] : null;
  });
  protected readonly extracting = computed(() => isExtractionActive(this.draftQuery.data()?.extractionStatus));
  protected readonly loadError = computed(() => {
    const error = this.draftQuery.error();
    return error instanceof HttpErrorResponse && error.status === 404
      ? 'This draft or its original document is no longer available.'
      : 'The invoice draft could not be loaded.';
  });

  private readonly documentEik = toSignal(this.form.valueChanges.pipe(
    map(() => this.form.controls.supplier.controls.eik.value.trim())
  ), { initialValue: '' });
  private readonly exactEik = computed(() => this.documentEik().replace(/[^\p{Nd}]/gu, ''));
  protected readonly exactSupplierQuery = injectQuery(() => {
    const eik = this.exactEik();
    return {
      queryKey: ['persons', 'exact-eik', eik],
      queryFn: async () => ({ eik, people: await this.persons.findByEik(eik) }),
      enabled: !!eik,
      refetchOnWindowFocus: false,
      retry: false
    };
  });
  private readonly exactSupplierResult = computed(() => {
    const result = this.exactSupplierQuery.data();
    return result?.eik === this.exactEik() ? result : undefined;
  });
  protected readonly exactSuppliers = computed(() => this.exactSupplierResult()?.people ?? EMPTY_SUPPLIERS);
  protected readonly canAddSupplier = computed(() => {
    if (!this.draftQuery.data() || this.selectedSupplier()) return false;
    if (!this.documentEik()) return !this.extracting();

    return this.exactSupplierQuery.isSuccess() && !this.exactSupplierQuery.isFetching()
      && this.exactSupplierResult()?.people.length === 0;
  });
  protected readonly availableSupplierEik = computed(() =>
    this.documentEik() ? null : this.selectedSupplier()?.eik ?? null);

  protected get supplierEikMissing(): boolean {
    return this.form.controls.supplier.controls.eik.touched && !this.documentEik();
  }

  private readonly supplierInput = toSignal(this.supplierSearch.valueChanges, { initialValue: '' });
  private readonly manualSupplierResults = toSignal(this.supplierSearch.valueChanges.pipe(
    switchMap((value) => typeof value === 'string' && value.trim()
      ? timer(250).pipe(
          switchMap(() => this.persons.searchSuppliers(value)
            .then((people) => ({ people, error: false, pending: false }))
            .catch(() => ({ people: EMPTY_SUPPLIERS, error: true, pending: false }))),
          startWith({ people: EMPTY_SUPPLIERS, error: false, pending: true })
        )
      : of({ people: EMPTY_SUPPLIERS, error: false, pending: false }))
  ), { initialValue: { people: EMPTY_SUPPLIERS, error: false, pending: false } });
  protected readonly supplierResults = computed(() => {
    const value = this.supplierInput();
    return typeof value === 'string' && value.trim()
      ? this.manualSupplierResults()
      : { people: this.exactSuppliers(), error: false, pending: false };
  });

  protected readonly differences = toSignal(this.form.valueChanges.pipe(
    map(() => {
      const { totalValueExcludingVat, vat, totalValueIncludingVat, vatRate } = this.form.controls;
      return invoiceReviewAmountDifferences(
        totalValueExcludingVat.value, vat.value, totalValueIncludingVat.value, vatRate.value);
    })
  ), { initialValue: { vat: false, total: false } });
  protected readonly needsConfirmation = computed(() =>
    this.differences().vat || this.differences().total || this.serverRequiresConfirmation());

  protected readonly parties = [
    { key: 'supplier', title: 'Supplier on document' },
    { key: 'recipient', title: 'Recipient on document' }
  ] as const;
  protected readonly partyFields = [
    { key: 'name', label: 'Name', maxLength: 250 },
    { key: 'eik', label: 'Tax identifier (EIK / EGN)', maxLength: 13 },
    { key: 'vatNumber', label: 'VAT number', maxLength: 32 },
    { key: 'address', label: 'Address', maxLength: 500 }
  ] as const;
  protected readonly lineFields = [
    { key: 'code', label: 'Code', type: 'text', step: null, maxLength: 100 },
    { key: 'description', label: 'Description', type: 'text', step: null, maxLength: 1000 },
    { key: 'quantity', label: 'Quantity', type: 'number', step: '0.0001', maxLength: null },
    { key: 'unit', label: 'Unit', type: 'text', step: null, maxLength: 50 },
    { key: 'unitPrice', label: 'Unit price', type: 'number', step: '0.0001', maxLength: null },
    { key: 'discount', label: 'Discount', type: 'number', step: '0.0001', maxLength: null },
    { key: 'amount', label: 'Line amount', type: 'number', step: '0.01', maxLength: null }
  ] as const;

  constructor() {
    effect(() => {
      const draft = this.draftQuery.data();
      if (draft && !this.saving() && !this.conflict() && !this.addingSupplier() && draft !== this.appliedDraft) {
        if (!this.appliedDraft || this.form.pristine) {
          fillInvoiceReviewForm(this.form, this.builder, draft);
        } else {
          fillPristineInvoiceReviewSupplier(this.form, draft);
        }
        this.appliedDraft = draft;
      }
    });

    effect(() => {
      const eik = this.exactEik();
      const result = this.exactSupplierResult();
      if (this.addingSupplier() || this.saving() || this.conflict() || this.supplierEdited) return;

      if (this.automaticSupplierEik && this.automaticSupplierEik !== eik) {
        this.automaticSupplierEik = '';
        this.writeRegistrySupplier(null);
      }

      if (!result || !this.exactSupplierQuery.isSuccess() || this.exactSupplierQuery.isFetching()) return;
      const supplier = result.people.length === 1 ? result.people[0] : null;
      this.automaticSupplierEik = supplier ? eik : '';
      if (this.selectedSupplier()?.id !== supplier?.id) this.writeRegistrySupplier(supplier);
    });

    this.supplierSearch.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((value) => {
      if (typeof value === 'string') {
        this.supplierEdited = true;
        this.selectedSupplier.set(null);
        this.form.controls.supplierId.setValue('');
      }
    });

    const { totalValueExcludingVat, vatRate, vat, totalValueIncludingVat } = this.form.controls;
    merge(totalValueExcludingVat.valueChanges, vatRate.valueChanges, vat.valueChanges, totalValueIncludingVat.valueChanges)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => {
        this.form.controls.confirmAmountMismatch.setValue(false, { emitEvent: false });
        this.serverRequiresConfirmation.set(false);
      });
  }

  protected readonly displaySupplier = (value: string | DashboardPersonLookup | null): string =>
    typeof value === 'string' ? value : value?.displayName ?? '';

  protected selectSupplier(supplier: DashboardPersonLookup): void {
    this.supplierEdited = true;
    this.writeRegistrySupplier(supplier);
  }

  protected addSupplier(): void {
    if (!this.canAddSupplier() || this.addingSupplier() || this.saving() || this.conflict()) return;

    const { name, address } = this.form.controls.supplier.getRawValue();
    this.addingSupplier.set(true);
    this.dialog.open<AddPersonDialogComponent, AddPersonSupplierData, true | DashboardPersonLookup>(AddPersonDialogComponent, {
      data: { name, address, eik: this.exactEik() },
      autoFocus: false,
      width: '72rem',
      maxWidth: 'calc(100vw - 2rem)'
    }).afterClosed().pipe(takeUntilDestroyed(this.destroyRef)).subscribe((supplier) => {
      if (supplier && supplier !== true) {
        this.selectSupplier(supplier);
        if (this.exactEik()) void this.exactSupplierQuery.refetch();
      }
      this.addingSupplier.set(false);
    });
  }

  protected useSelectedSupplierEik(): void {
    const eik = this.availableSupplierEik();
    const control = this.form.controls.supplier.controls.eik;
    if (!eik || control.value.trim()) return;

    control.markAsDirty();
    control.setValue(eik);
  }

  private writeRegistrySupplier(supplier: DashboardPersonLookup | null): void {
    this.selectedSupplier.set(supplier);
    this.form.controls.supplierId.setValue(supplier?.id ?? '');
    if (supplier) this.supplierSearch.setValue(supplier);
    else this.supplierSearch.reset('', { emitEvent: false });
  }

  protected addLine(): void {
    this.form.controls.lines.push(createInvoiceReviewLine(this.builder));
    this.form.controls.lines.markAsDirty();
  }

  protected removeLine(index: number): void {
    this.form.controls.lines.removeAt(index);
    this.form.controls.lines.markAsDirty();
  }

  protected reviewFieldLabel(field?: string): string {
    const name = field?.replace(/^request\./i, '') ?? '';
    const line = /^lines\[(\d+)\]\.?(.*)$/i.exec(name);
    if (line) {
      const label = this.lineFields.find((entry) => entry.key.toLowerCase() === line[2].toLowerCase())?.label;
      return [`Line ${Number(line[1]) + 1}`, label ?? ''].filter(Boolean).join(' · ');
    }

    const labels: Record<string, string> = {
      supplierid: 'Registered supplier', totalvalueexcludingvat: 'Taxable amount',
      vat: 'VAT amount', vatrate: 'VAT rate', totalvalueincludingvat: 'Total including VAT',
      confirmamountmismatch: 'Confirm amounts', date: 'Invoice date'
    };
    return labels[name.toLowerCase()] ?? name.replace(/([a-z])([A-Z])/g, '$1 $2').replaceAll('.', ' · ');
  }

  protected async approve(): Promise<void> {
    if (this.saving() || this.conflict() || this.addingSupplier()) return;

    this.submitError.set('');
    this.fieldErrors.set([]);
    if (!this.documentEik() || this.form.invalid) {
      this.form.markAllAsTouched();
      this.submitError.set(this.documentEik()
        ? 'Complete the required fields and correct the highlighted values.'
        : 'Enter the tax identifier (EIK / EGN) in Supplier on document before approving.');
      return;
    }

    const request = toInvoiceApprovalRequest(this.form);
    if (this.form.controls.paymentTime.value && !request.paymentDate) {
      this.submitError.set('Enter a payment date when you provide a payment time.');
      return;
    }
    if (this.needsConfirmation() && !request.confirmAmountMismatch) {
      this.submitError.set('Confirm the amounts from the original document before approving.');
      return;
    }

    this.saving.set(true);
    try {
      const approved = await this.drafts.approve(this.invoiceId, request);
      await this.drafts.refreshLists();
      if (!this.destroyRef.destroyed) {
        await this.router.navigate(['/invoices'], { queryParams: { approved: approved.id }, replaceUrl: true });
      }
    } catch (error) {
      if (error instanceof HttpErrorResponse && error.status === 409) {
        this.conflict.set(true);
        this.submitError.set('This invoice is no longer available for approval. Your corrections were not saved.');
        await this.drafts.refreshLists();
      } else {
        const details = error instanceof HttpErrorResponse ? error.error?.details : undefined;
        if (Array.isArray(details)) {
          this.fieldErrors.set(details);
          this.serverRequiresConfirmation.set(details.some((detail) =>
            detail.field?.toLowerCase().endsWith('confirmamountmismatch')));
          this.submitError.set('Correct the listed fields to approve the invoice.');
        } else {
          this.submitError.set('Approval could not be confirmed. Your corrections are still here. Try again.');
        }
      }
    } finally {
      this.saving.set(false);
    }
  }
}
