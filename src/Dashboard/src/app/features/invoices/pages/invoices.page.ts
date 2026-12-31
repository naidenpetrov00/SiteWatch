import { HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, effect, inject, signal, viewChild } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog, MatDialogModule } from '@angular/material/dialog';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import { MatTabsModule } from '@angular/material/tabs';
import { ActivatedRoute, Router } from '@angular/router';

import { ActionButtonComponent } from '../../../shared/ui/action-button/action-button.component';
import { DataTableComponent } from '../../../shared/data-table/data-table.component';
import {
  DataTableColumn,
  DataTableRowAction,
  DataTableRowActionEvent,
  DataTableState
} from '../../../shared/data-table/data-table.types';
import { AddInvoiceDialogComponent } from '../components/add-invoice-dialog/add-invoice-dialog.component';
import { InvoiceDialogComponent } from '../components/invoice-dialog/invoice-dialog.component';
import { InvoiceIntakeDialogComponent, InvoiceIntakeResult } from '../components/invoice-intake-dialog/invoice-intake-dialog.component';
import { InvoiceProductsDialogComponent } from '../components/invoice-products-dialog.component';
import { InvoiceReviewTableComponent } from '../components/invoice-review-table/invoice-review-table.component';
import { DashboardInvoice } from '../models/dashboard-invoice.model';
import { DashboardInvoicesService } from '../services/dashboard-invoices.service';
import { invoicePaymentClockTime } from '../utils/invoice-document-dates';
import {
  formatInvoiceAmountValue,
  formatInvoiceDateTimeValue,
  formatInvoiceDateValue,
  formatInvoiceDocumentDateValue
} from '../utils/invoice-formatters';

const INVOICE_COLUMNS: readonly DataTableColumn<DashboardInvoice>[] = [
  {
    key: 'numberId',
    label: 'NumberId',
    sortable: true,
    cellType: 'button'
  },
  {
    key: 'isComplete',
    label: 'Complete',
    sortable: true,
    align: 'center',
    filter: { kind: 'boolean', placeholder: 'Filter Complete' }
  },
  {
    key: 'id',
    label: 'Id',
    sortable: true,
    filter: { kind: 'text', placeholder: 'Filter Id' }
  },
  {
    key: 'invoiceNumber',
    label: 'Invoice Number',
    sortable: true,
    filter: { kind: 'text', placeholder: 'Filter Invoice Number' }
  },
  {
    key: 'date',
    label: 'Date',
    sortable: true,
    filter: { kind: 'text', placeholder: 'Filter Date' },
    displayFormatter: formatInvoiceDocumentDateValue
  },
  {
    key: 'created',
    label: 'Created',
    sortable: true,
    filter: { kind: 'text', placeholder: 'Filter Created' },
    displayFormatter: (value) => formatInvoiceDateValue(value)
  },
  {
    key: 'submittedFromSiteName',
    label: 'Uploaded From',
    sortable: true,
    filter: { kind: 'text', placeholder: 'Filter Uploaded From' }
  },
  {
    key: 'supplierId',
    label: 'Supplier',
    sortable: true,
    cellType: 'button',
    valueAccessor: (invoice) => invoice.supplierDisplayLabel,
    filter: {
      kind: 'text',
      placeholder: 'Filter Supplier',
      valueAccessor: (invoice) => invoice.supplierDisplayLabel
    }
  },
  {
    key: 'taxIdentifier',
    label: 'Tax Identifier',
    sortable: true,
    filter: { kind: 'text', placeholder: 'Filter Tax Identifier' }
  },
  {
    key: 'address',
    label: 'Address',
    sortable: true,
    filter: { kind: 'text', placeholder: 'Filter Address' }
  },
  {
    key: 'email',
    label: 'Email',
    sortable: true,
    filter: { kind: 'text', placeholder: 'Filter Email' }
  },
  {
    key: 'phoneNumber',
    label: 'Phone Number',
    sortable: true,
    filter: { kind: 'text', placeholder: 'Filter Phone Number' }
  },
  {
    key: 'contactPerson',
    label: 'Contact Person',
    sortable: true,
    filter: { kind: 'text', placeholder: 'Filter Contact Person' }
  },
  {
    key: 'paymentTerm',
    label: 'Payment Term',
    sortable: true,
    filter: { kind: 'text', placeholder: 'Filter Payment Term (date)' },
    displayFormatter: formatInvoiceDocumentDateValue
  },
  {
    key: 'totalValueExcludingVat',
    label: 'Total Excluding VAT',
    sortable: true,
    align: 'end',
    filter: { kind: 'number', placeholder: 'Filter Total Excluding VAT' },
    displayFormatter: (value) => formatInvoiceAmountValue(value)
  },
  {
    key: 'vat',
    label: 'VAT',
    sortable: true,
    align: 'end',
    filter: { kind: 'number', placeholder: 'Filter VAT' },
    displayFormatter: (value) => formatInvoiceAmountValue(value)
  },
  {
    key: 'totalValueIncludingVat',
    label: 'Total Including VAT',
    sortable: true,
    align: 'end',
    filter: { kind: 'number', placeholder: 'Filter Total Including VAT' },
    displayFormatter: (value) => formatInvoiceAmountValue(value)
  },
  {
    key: 'paymentDate',
    label: 'Payment Date',
    sortable: true,
    filter: { kind: 'text', placeholder: 'Filter Payment Date' },
    displayFormatter: (value) => formatInvoiceDateTimeValue(value)
  },
  {
    key: 'paymentTime',
    label: 'Payment Time',
    sortable: true,
    filter: { kind: 'text', placeholder: 'Filter Payment Time' },
    displayFormatter: (value, invoice) => invoice.hasReviewedDocument
      ? invoicePaymentClockTime(invoice.paymentTime) || '—'
      : formatInvoiceDateTimeValue(value)
  },
  {
    key: 'paymentMethod',
    label: 'Payment Method',
    sortable: true,
    filter: { kind: 'text', placeholder: 'Filter Payment Method' }
  }
] as const;

@Component({
  selector: 'app-invoices-page',
  imports: [
    ActionButtonComponent, DataTableComponent, MatButtonModule, MatDialogModule,
    MatSnackBarModule, MatTabsModule, InvoiceReviewTableComponent
  ],
  templateUrl: './invoices.page.html',
  styleUrl: './invoices.page.css',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class InvoicesPage {
  private readonly dashboardInvoicesService = inject(DashboardInvoicesService);
  private readonly dialog = inject(MatDialog);
  private readonly snackBar = inject(MatSnackBar);
  private readonly route = inject(ActivatedRoute, { optional: true });
  private readonly router = inject(Router);
  private readonly invoiceTable = viewChild<DataTableComponent<DashboardInvoice>>('invoiceTable');
  private readonly targetInvoiceId =
    this.route?.snapshot.queryParamMap.get('approved') ?? this.route?.snapshot.queryParamMap.get('invoice');
  private initialFilterApplied = false;
  private readonly downloadingIds = signal<ReadonlySet<string>>(new Set());

  readonly invoices = signal<readonly DashboardInvoice[]>([]);
  readonly invoicesFilteredCount = signal(0);
  readonly invoicesTotalCount = signal(0);
  readonly tableState = signal<DataTableState<DashboardInvoice> | null>(null);
  readonly columns = INVOICE_COLUMNS;
  readonly rowActions: readonly DataTableRowAction<DashboardInvoice>[] = [
    {
      id: 'products',
      label: 'Products',
      ariaLabelAccessor: (invoice) => `Products for invoice #${invoice.numberId}`
    },
    {
      id: 'download-document',
      label: 'Download document',
      ariaLabelAccessor: (invoice) => `Download document for invoice #${invoice.numberId}`,
      disabledPredicate: (invoice) => this.downloadingIds().has(invoice.id)
    }
  ];
  readonly pageSize = 50;
  readonly pageSizeOptions = [50, 100, 500, 1000] as const;
  readonly selectedTab = signal(this.route?.snapshot.queryParamMap.get('tab') === 'for-review' ? 1 : 0);
  readonly focusedInvoice = signal(!!this.targetInvoiceId);
  readonly justApproved = signal(this.route?.snapshot.queryParamMap.has('approved') ?? false);
  readonly draftUploadRevision = signal(0);
  readonly isIncompleteInvoice = (invoice: DashboardInvoice): boolean =>
    invoice.isComplete !== true;

  constructor() {
    effect(() => {
      const tableState = this.tableState();

      if (!tableState) {
        return;
      }

      this.dashboardInvoicesService.setTableState(tableState);
    });

    effect(() => {
      const dashboardInvoices = this.dashboardInvoicesService.dashboardInvoicesQuery.data();

      if (!dashboardInvoices) {
        return;
      }

      this.invoices.set(dashboardInvoices.items);
      this.invoicesFilteredCount.set(dashboardInvoices.filteredCount);
      this.invoicesTotalCount.set(dashboardInvoices.totalCount);
    });
  }

  onTableStateChange(state: DataTableState<DashboardInvoice>): void {
    const table = this.invoiceTable();
    if (table && this.targetInvoiceId && !this.initialFilterApplied) {
      // The first table state has already read the table's required inputs.
      this.initialFilterApplied = true;
      table.onFilterValueChange('id', this.targetInvoiceId);
      table.applySearchFilters();
      return;
    }

    this.tableState.set(state);
  }

  showAllInvoices(): void {
    this.invoiceTable()?.clearFilters();
    this.focusedInvoice.set(false);
    this.justApproved.set(false);
    void this.router.navigate([], {
      relativeTo: this.route, queryParamsHandling: 'merge', queryParams: { approved: null, invoice: null }, replaceUrl: true
    });
  }

  openAddInvoiceDialog(): void {
    this.dialog.open<InvoiceIntakeDialogComponent, undefined, InvoiceIntakeResult>(InvoiceIntakeDialogComponent, {
      width: '38rem',
      maxWidth: 'calc(100vw - 2rem)',
      maxHeight: 'calc(100dvh - 2rem)'
    }).afterClosed().subscribe((result) => {
      if (result === 'submitted') {
        this.draftUploadRevision.update((revision) => revision + 1);
        this.selectedTab.set(1);
      } else if (result === 'manual') {
        this.dialog.open(AddInvoiceDialogComponent, {
          autoFocus: false,
          width: '72rem',
          maxWidth: 'calc(100vw - 2rem)'
        });
      }
    });
  }

  onCellButtonClicked(event: { row: DashboardInvoice; column: DataTableColumn<DashboardInvoice> }): void {
    if (event.column.key !== 'numberId') {
      return;
    }

    this.dialog.open(InvoiceDialogComponent, {
      autoFocus: false,
      width: '72rem',
      maxWidth: 'calc(100vw - 2rem)',
      data: event.row
    });
  }

  onRowActionClicked({ row, action }: DataTableRowActionEvent<DashboardInvoice>): void {
    switch (action.id) {
      case 'products':
        this.dialog.open(InvoiceProductsDialogComponent, {
          width: '64rem',
          maxWidth: 'calc(100vw - 2rem)',
          maxHeight: 'calc(100dvh - 2rem)',
          autoFocus: 'dialog',
          data: { id: row.id, numberId: row.numberId }
        });
        break;
      case 'download-document':
        void this.downloadDocument(row);
        break;
    }
  }

  private async downloadDocument(invoice: DashboardInvoice): Promise<void> {
    if (this.downloadingIds().has(invoice.id)) {
      return;
    }

    this.downloadingIds.update((ids) => new Set(ids).add(invoice.id));
    try {
      await this.dashboardInvoicesService.downloadDocument(invoice.id);
    } catch (error) {
      const message = error instanceof HttpErrorResponse && error.status === 404
        ? 'No document is available for this invoice.'
        : 'The document could not be downloaded. Try again.';
      this.snackBar.open(`Invoice #${invoice.numberId}. ${message}`, 'Dismiss');
    } finally {
      this.downloadingIds.update((ids) => {
        const remaining = new Set(ids);
        remaining.delete(invoice.id);
        return remaining;
      });
    }
  }
}
