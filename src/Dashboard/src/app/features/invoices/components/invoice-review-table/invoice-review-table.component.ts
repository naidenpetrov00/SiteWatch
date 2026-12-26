import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { injectQuery, keepPreviousData } from '@tanstack/angular-query-experimental';

import { DataTableComponent } from '../../../../shared/data-table/data-table.component';
import { DataTableColumn, DataTableState } from '../../../../shared/data-table/data-table.types';
import { InvoiceDraftSummary, InvoiceDraftsService } from '../../services/invoice-drafts.service';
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
      [pageSize]="pageSize"
      [pageSizeOptions]="pageSizeOptions"
      [resetPageToken]="uploadRevision()"
      (tableStateChange)="setPage($event)"
    />
  `,
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class InvoiceReviewTableComponent {
  private readonly drafts = inject(InvoiceDraftsService);
  readonly active = input.required<boolean>();
  readonly uploadRevision = input.required<number>();

  protected readonly pageSize = 50;
  protected readonly pageSizeOptions = [50, 100, 500] as const;
  protected readonly columns: readonly DataTableColumn<InvoiceDraftSummary>[] = [
    { key: 'numberId', label: 'Draft number', sortable: false },
    { key: 'created', label: 'Submitted', sortable: false, displayFormatter: formatInvoiceDateTimeValue },
    { key: 'sourceSite', label: 'Source site', sortable: false, valueAccessor: (draft) => draft.sourceSite?.name ?? '—' }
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
      placeholderData: keepPreviousData
    };
  });

  protected setPage(state: DataTableState<InvoiceDraftSummary>): void {
    const { pageIndex, pageSize } = state.page;
    const revision = this.uploadRevision();
    this.page.update((current) =>
      current.pageIndex === pageIndex && current.pageSize === pageSize && current.revision === revision
        ? current
        : { pageIndex, pageSize, revision });
  }
}
