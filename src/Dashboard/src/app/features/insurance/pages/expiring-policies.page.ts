import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { injectQuery, keepPreviousData } from '@tanstack/angular-query-experimental';

import { DataTableComponent } from '../../../shared/data-table/data-table.component';
import { DataTableColumn, DataTableState } from '../../../shared/data-table/data-table.types';
import { insuranceError } from '../insurance-errors';
import { ExpiringPolicy, InsurancePage } from '../insurance.models';
import { InsuranceService } from '../insurance.service';

interface ExpiringPolicyRow extends ExpiringPolicy {
  insurer: string;
  endDate: string;
}

@Component({
  selector: 'app-expiring-policies',
  imports: [DataTableComponent, MatButtonModule],
  template: `
    <div class="insurance-section">
      @if (expiring.isFetching()) {
        <p role="status">Loading expiring policies…</p>
      }
      @if (expiring.isError()) {
        <p class="insurance-message insurance-error" role="alert">{{ loadError() }}</p>
        <button mat-stroked-button type="button" (click)="expiring.refetch()">Retry</button>
      }
      <app-data-table
        [hidden]="expiring.isError()"
        tableLabel="Policies Expiring in the Next 30 Days"
        tableEyebrow=""
        emptyMessage="No policies expire in this period."
        [columns]="columns"
        [rows]="rows()"
        [overallRowsTotal]="expiring.data()?.totalCount ?? 0"
        [filteredRowsTotal]="expiring.data()?.filteredCount ?? 0"
        [pageSize]="50"
        [pageSizeOptions]="pageSizeOptions"
        [showFilterControls]="false"
        [showExport]="false"
        (tableStateChange)="setPage($event)"
      />
    </div>
  `,
  styleUrl: '../insurance.css',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class ExpiringPoliciesPage {
  private readonly insurance = inject(InsuranceService);
  private readonly pageIndex = signal(0);
  private readonly pageSize = signal(50);

  readonly pageSizeOptions = [25, 50, 100] as const;
  readonly expiring = injectQuery<InsurancePage<ExpiringPolicy>>(() => ({
    ...this.insurance.expiringOptions(this.pageIndex(), this.pageSize()),
    placeholderData: keepPreviousData
  }));
  readonly loadError = computed(() => insuranceError(this.expiring.error(), 'Expiring policies could not be loaded.'));
  readonly rows = computed<readonly ExpiringPolicyRow[]>(() =>
    (this.expiring.data()?.items ?? []).map(row => ({
      ...row, insurer: row.policy.insurer, endDate: row.policy.endDate
    }))
  );
  readonly columns: readonly DataTableColumn<ExpiringPolicyRow>[] = [
    {
      key: 'siteName', label: 'Site', cellType: 'internal-link', sortable: false,
      linkRouteAccessor: row => ['/sites', row.policy.siteId, 'insurance', 'policies']
    },
    {
      key: 'policy', label: 'Policy number', cellType: 'internal-link', sortable: false,
      valueAccessor: row => row.policy.policyNumber,
      linkRouteAccessor: row => ['/sites', row.policy.siteId, 'insurance', 'policies', row.policy.id]
    },
    { key: 'insurer', label: 'Insurer', sortable: false },
    { key: 'endDate', label: 'Ends on', sortable: false }
  ];

  setPage(state: DataTableState<ExpiringPolicyRow>): void {
    this.pageIndex.set(state.page.pageIndex);
    this.pageSize.set(state.page.pageSize);
  }
}
