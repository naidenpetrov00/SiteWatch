import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';
import { RouterLink } from '@angular/router';
import { injectQuery, keepPreviousData } from '@tanstack/angular-query-experimental';

import { DataTableComponent } from '../../../shared/data-table/data-table.component';
import { DataTableColumn, DataTableState } from '../../../shared/data-table/data-table.types';
import { InsuranceRequestDialogComponent } from '../components/insurance-request-dialog.component';
import { InsuranceSitePickerComponent } from '../components/insurance-site-picker.component';
import { insuranceError } from '../insurance-errors';
import {
  DashboardInsuranceRequest, InsurancePage, InsuranceSite, RequestFilter, coverageLabels, requestStatusLabels
} from '../insurance.models';
import { InsuranceService } from '../insurance.service';

interface RequestRow {
  id: string;
  siteId: string;
  siteName: string;
  coverage: string;
  status: string;
  submittedAt: string;
}

@Component({
  selector: 'app-insurance-requests',
  imports: [
    DataTableComponent, InsuranceSitePickerComponent, MatButtonModule,
    MatFormFieldModule, MatSelectModule, RouterLink
  ],
  template: `
    <div class="insurance-toolbar">
      <app-insurance-site-picker [site]="site()" (siteChange)="changeSite($event)" />
      <mat-form-field appearance="outline">
        <mat-label>Request status</mat-label>
        <mat-select [value]="status()" (selectionChange)="changeStatus($event.value)">
          @for (option of statusOptions; track option.value) {
            <mat-option [value]="option.value">{{ option.label }}</mat-option>
          }
        </mat-select>
      </mat-form-field>
      @if (site(); as selectedSite) {
        <a mat-stroked-button [routerLink]="['/sites', selectedSite.id, 'insurance', 'policies']">
          Open Site Policies
        </a>
      }
      @if (site() || status() !== 'open') {
        <button mat-button type="button" (click)="clearFilters()">Clear filters</button>
      }
    </div>
    @if (queue.isFetching()) {
      <p role="status">Loading insurance requests…</p>
    }
    @if (queue.isError()) {
      <p class="insurance-message insurance-error" role="alert">{{ loadError() }}</p>
      <button mat-stroked-button type="button" (click)="queue.refetch()">Retry</button>
    }
    <app-data-table
      [hidden]="queue.isError()"
      tableLabel="Insurance Requests"
      tableEyebrow=""
      emptyMessage="No requests match the selected filters."
      [columns]="columns"
      [rows]="rows()"
      [overallRowsTotal]="queue.data()?.totalCount ?? 0"
      [filteredRowsTotal]="queue.data()?.filteredCount ?? 0"
      [pageSize]="50"
      [pageSizeOptions]="pageSizeOptions"
      [showFilterControls]="false"
      [showExport]="false"
      [resetPageToken]="resetPageToken()"
      (tableStateChange)="setPage($event)"
      (cellButtonClicked)="openRequest($event.row)"
    />
  `,
  styleUrl: '../insurance.css',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class InsuranceRequestsPage {
  private readonly insurance = inject(InsuranceService);
  private readonly dialog = inject(MatDialog);
  private readonly pageIndex = signal(0);
  private readonly pageSize = signal(50);
  private readonly submittedDate = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

  readonly site = signal<InsuranceSite | null>(null);
  readonly status = signal<RequestFilter>('open');
  readonly resetPageToken = signal(0);
  readonly pageSizeOptions = [25, 50, 100] as const;
  readonly statusOptions: readonly { value: RequestFilter; label: string }[] = [
    { value: 'open', label: 'Open requests' },
    { value: 'all', label: 'All statuses' },
    { value: 'Submitted', label: requestStatusLabels.Submitted },
    { value: 'InProgress', label: requestStatusLabels.InProgress },
    { value: 'PolicyIssued', label: requestStatusLabels.PolicyIssued },
    { value: 'ClosedWithoutPolicy', label: requestStatusLabels.ClosedWithoutPolicy }
  ];
  readonly queue = injectQuery<InsurancePage<DashboardInsuranceRequest>>(() => ({
    ...this.insurance.queueOptions(this.site()?.id ?? '', this.status(), this.pageIndex(), this.pageSize()),
    placeholderData: keepPreviousData
  }));
  readonly loadError = computed(() => insuranceError(this.queue.error(), 'The request queue could not be loaded.'));
  readonly rows = computed<readonly RequestRow[]>(() => (this.queue.data()?.items ?? []).map(({ siteName, request }) => ({
    id: request.id,
    siteId: request.siteId,
    siteName,
    coverage: coverageLabels[request.coverage],
    status: requestStatusLabels[request.status],
    submittedAt: this.submittedDate.format(new Date(request.submittedAt))
  })));
  readonly columns: readonly DataTableColumn<RequestRow>[] = [
    {
      key: 'siteName', label: 'Site', cellType: 'button', sortable: false,
      ariaLabelAccessor: row => `Open ${row.siteName} insurance request submitted ${row.submittedAt}`,
      buttonDisabledPredicate: () => this.queue.isPlaceholderData()
    },
    { key: 'status', label: 'Status', sortable: false },
    { key: 'coverage', label: 'Requested coverage', sortable: false },
    { key: 'submittedAt', label: 'Submitted', sortable: false }
  ];

  setPage(state: DataTableState<RequestRow>): void {
    this.pageIndex.set(state.page.pageIndex);
    this.pageSize.set(state.page.pageSize);
  }

  changeSite(site: InsuranceSite | null): void {
    this.site.set(site);
    this.resetPage();
  }

  changeStatus(status: RequestFilter): void {
    this.status.set(status);
    this.resetPage();
  }

  clearFilters(): void {
    this.site.set(null);
    this.status.set('open');
    this.resetPage();
  }

  openRequest(row: RequestRow): void {
    if (this.queue.isPlaceholderData() || this.queue.isError()) return;
    this.dialog.open(InsuranceRequestDialogComponent, {
      data: { siteId: row.siteId, requestId: row.id },
      width: '50rem',
      maxWidth: 'calc(100vw - 2rem)',
      autoFocus: 'first-heading'
    });
  }

  private resetPage(): void {
    this.pageIndex.set(0);
    this.resetPageToken.update(token => token + 1);
  }
}
