import { HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, computed, DestroyRef, effect, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { FormBuilder, FormControl, ReactiveFormsModule } from '@angular/forms';
import { MatAutocompleteModule } from '@angular/material/autocomplete';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { injectQuery } from '@tanstack/angular-query-experimental';
import { debounceTime, map, merge, of, switchMap } from 'rxjs';

import { DashboardPersonLookup } from '../../persons/models/dashboard-person-lookup.model';
import { DashboardPersonsService } from '../../persons/services/dashboard-persons.service';
import { InvoiceDraftPdfComponent } from '../components/invoice-draft-pdf.component';
import { INVOICE_EXTRACTION_STATUS, InvoiceDraftDetails, isExtractionActive } from '../models/invoice-draft.model';
import { InvoiceDraftsService } from '../services/invoice-drafts.service';
import {
  createInvoiceReviewForm, createInvoiceReviewLine, fillInvoiceReviewForm,
  invoiceReviewAmountDifferences, toInvoiceApprovalRequest
} from '../utils/invoice-draft-review.form';

interface ApprovalValidationError {
  field?: string;
  message?: string;
}

@Component({
  selector: 'app-invoice-draft-review-page',
  imports: [
    InvoiceDraftPdfComponent, MatAutocompleteModule, MatButtonModule, MatButtonToggleModule,
    ReactiveFormsModule, RouterLink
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
  private readonly serverRequiresConfirmation = signal(false);
  private initialized = false;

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

  protected readonly supplierResults = toSignal(this.supplierSearch.valueChanges.pipe(
    debounceTime(250),
    switchMap((value) => typeof value === 'string' && value.trim().length > 0
      ? this.persons.searchSuppliers(value).then((people) => ({ people, error: false })).catch(() => ({
          people: [] as readonly DashboardPersonLookup[],
          error: true
        }))
      : of({ people: [] as readonly DashboardPersonLookup[], error: false }))
  ), { initialValue: { people: [] as readonly DashboardPersonLookup[], error: false } });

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
      if (draft && !this.saving() && (!this.initialized || this.form.pristine)) {
        fillInvoiceReviewForm(this.form, this.builder, draft);
        this.initialized = true;
      }
    });

    this.supplierSearch.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((value) => {
      if (typeof value === 'string') {
        this.form.controls.supplierId.setValue('');
        this.form.markAsDirty();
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
    this.form.controls.supplierId.setValue(supplier.id);
    this.form.markAsDirty();
    const name = this.form.controls.supplier.controls.name;
    if (!name.value.trim()) name.setValue(supplier.displayName);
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
    if (this.saving() || this.conflict()) return;

    this.submitError.set('');
    this.fieldErrors.set([]);
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      this.submitError.set('Complete the required fields and correct the highlighted values.');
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
