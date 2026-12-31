import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { Router } from '@angular/router';
import { injectQuery, keepPreviousData } from '@tanstack/angular-query-experimental';

import { DataTableComponent } from '../../../../shared/data-table/data-table.component';
import { DataTableColumn, DataTableRowAction, DataTableState } from '../../../../shared/data-table/data-table.types';
import { INVOICE_EXTRACTION_STATUS, InvoiceDraftSummary } from '../../models/invoice-draft.model';
import { InvoiceDraftsService } from '../../services/invoice-drafts.service';
import { formatInvoiceDateTimeValue } from '../../utils/invoice-formatters';

@Component({
  selector: 'app-invoice-review-table',
  imports: [DataTableComponent, MatButtonModule],
  template: `
    @if (query.isPending()) {
      <p role="status">Loading invoices for review…</p>
    } @else if (query.isError()) {
      <p role="alert">Invoices for review could not be loaded.</p>
      <button mat-stroked-button type="button" (click)="query.refetch()">Retry</button>
    }
    <app-data-table
      tableLabel="For Review"
      emptyMessage="No invoices are awaiting review."
      [hidden]="query.isPending() || query.isError()"
      [showFilterControls]="false"
      [showExport]="false"
      [rows]="query.data()?.items ?? []"
      [filteredRowsTotal]="query.data()?.filteredCount ?? 0"
      [overallRowsTotal]="query.data()?.totalCount ?? 0"
      [columns]="columns"
      [rowActions]="rowActions"
      [pageSize]="pageSize"
      [pageSizeOptions]="pageSizeOptions"
      [resetPageToken]="uploadRevision()"
      (tableStateChange)="setPage($event)"
      (rowActionClicked)="openReview($event.row)"
    />
  `,
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class InvoiceReviewTableComponent {
  private readonly drafts = inject(InvoiceDraftsService);
  private readonly router = inject(Router);
  readonly active = input.required<boolean>();
  readonly uploadRevision = input.required<number>();

  protected readonly pageSize = 50;
  protected readonly pageSizeOptions = [50, 100, 500] as const;
  protected readonly columns: readonly DataTableColumn<InvoiceDraftSummary>[] = [
    { key: 'numberId', label: 'Draft number', sortable: false },
    { key: 'created', label: 'Submitted', sortable: false, displayFormatter: formatInvoiceDateTimeValue },
    { key: 'sourceSite', label: 'Source site', sortable: false, valueAccessor: (draft) => draft.sourceSite?.name ?? '—' },
    {
      key: 'extractionStatus',
      label: 'Extraction',
      sortable: false,
      cellType: 'status',
      valueAccessor: (draft) => INVOICE_EXTRACTION_STATUS[draft.extractionStatus]?.label ?? 'Status unavailable',
      statusTone: (draft) => INVOICE_EXTRACTION_STATUS[draft.extractionStatus]?.tone ?? 'neutral'
    }
  ];
  protected readonly rowActions: readonly DataTableRowAction<InvoiceDraftSummary>[] = [
    { id: 'review', label: 'Review', ariaLabelAccessor: (draft) => `Review draft ${draft.numberId}` }
  ];

  private readonly page = signal({ pageIndex: 0, pageSize: this.pageSize, revision: 0 });
  private readonly pageIndex = computed(() => this.page().revision === this.uploadRevision()
    ? this.page().pageIndex
    : 0);

  protected readonly query = injectQuery(() => {
    const pageIndex = this.pageIndex();
    const pageSize = this.page().pageSize;
    return {
      queryKey: ['invoices', 'drafts', this.uploadRevision(), pageIndex, pageSize],
      queryFn: () => this.drafts.list(pageIndex, pageSize),
      enabled: this.active(),
      staleTime: 0,
      refetchInterval: this.active() ? 10_000 : false,
      placeholderData: keepPreviousData
    };
  });

  protected openReview(draft: InvoiceDraftSummary): void {
    void this.router.navigate(['/invoices', 'drafts', draft.id, 'review']);
  }

  protected setPage(state: DataTableState<InvoiceDraftSummary>): void {
    const { pageIndex, pageSize } = state.page;
    const revision = this.uploadRevision();
    this.page.update((current) =>
      current.pageIndex === pageIndex && current.pageSize === pageSize && current.revision === revision
        ? current
        : { pageIndex, pageSize, revision });
  }
}
