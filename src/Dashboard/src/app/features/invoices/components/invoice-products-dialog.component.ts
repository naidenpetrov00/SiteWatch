import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule } from '@angular/material/dialog';

import { DataTableComponent } from '../../../shared/data-table/data-table.component';
import { DataTableColumn } from '../../../shared/data-table/data-table.types';
import { DashboardInvoiceProduct } from '../models/dashboard-invoice-product.model';
import { DashboardInvoice } from '../models/dashboard-invoice.model';
import { DashboardInvoicesService } from '../services/dashboard-invoices.service';

const PRODUCT_COLUMNS: readonly DataTableColumn<DashboardInvoiceProduct>[] = [
  { key: 'code', label: 'Code', sortable: false },
  { key: 'description', label: 'Description', sortable: false },
  { key: 'quantity', label: 'Quantity', sortable: false, align: 'end' },
  { key: 'unit', label: 'Unit', sortable: false },
  { key: 'unitPrice', label: 'Unit price', sortable: false, align: 'end' },
  {
    key: 'discount',
    label: 'Discount',
    sortable: false,
    align: 'end',
    displayFormatter: (_, product) => {
      if (product.discount === null) {
        return '—';
      }

      switch (product.discountKind) {
        case 'percent':
          return product.discount + '%';
        case 'amount':
          return product.discount + ' (amount)';
        default:
          return product.discount;
      }
    }
  },
  { key: 'amount', label: 'Line amount', sortable: false, align: 'end' }
];

@Component({
  selector: 'app-invoice-products-dialog',
  imports: [DataTableComponent, MatButtonModule, MatDialogModule],
  template: `
    <h2 mat-dialog-title>Products for invoice #{{ invoice.numberId }}</h2>
    <mat-dialog-content>
      @if (products(); as rows) {
        @if (rows.length === 0) {
          <p role="status">No products are recorded for this invoice.</p>
        } @else {
          <app-data-table
            tableEyebrow=""
            tableLabel="Product lines"
            [columns]="columns"
            [rows]="rows"
            [filteredRowsTotal]="rows.length"
            [overallRowsTotal]="rows.length"
            [showFilterControls]="false"
            [showExport]="false"
            [showPagination]="false"
          />
        }
      } @else if (loadFailed()) {
        <p role="alert">Products could not be loaded.</p>
        <button mat-button type="button" (click)="loadProducts()">Retry</button>
      } @else {
        <p role="status">Loading products…</p>
      }
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button mat-button type="button" mat-dialog-close>Close</button>
    </mat-dialog-actions>
  `,
  styles: `
    app-data-table {
      --data-table-min-width: 46rem;
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class InvoiceProductsDialogComponent {
  private readonly invoices = inject(DashboardInvoicesService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly invoice = inject<Pick<DashboardInvoice, 'id' | 'numberId'>>(MAT_DIALOG_DATA);
  protected readonly columns = PRODUCT_COLUMNS;
  protected readonly products = signal<readonly DashboardInvoiceProduct[] | null>(null);
  protected readonly loadFailed = signal(false);

  constructor() {
    this.loadProducts();
  }

  protected loadProducts(): void {
    this.loadFailed.set(false);
    this.invoices.getProducts(this.invoice.id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (products) => this.products.set(products),
        error: () => this.loadFailed.set(true)
      });
  }
}
