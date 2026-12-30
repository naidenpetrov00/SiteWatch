import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  input,
  output,
  signal
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatPaginatorModule, PageEvent } from '@angular/material/paginator';
import { MatSelectModule } from '@angular/material/select';
import { MatSortModule, Sort } from '@angular/material/sort';
import { MatTableModule } from '@angular/material/table';
import { MatTooltipModule } from '@angular/material/tooltip';

import {
  DataTableColumn,
  DataTableExportRequest,
  DataTableFilterMode,
  DataTablePageState,
  DataTableRowAction,
  DataTableRowActionEvent,
  DataTableState,
  DataTableSortState
} from './data-table.types';
import {
  areFilterStatesEqual,
  formatCellValue,
  getColumnValue,
  normalizeFilterState,
} from './data-table.utils';
import { ActionButtonComponent } from '../ui/action-button/action-button.component';

@Component({
  selector: 'app-data-table',
  imports: [
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    MatPaginatorModule,
    MatSelectModule,
    MatSortModule,
    MatTableModule,
    MatTooltipModule,
    RouterLink,
    ActionButtonComponent
  ],
  templateUrl: './data-table.component.html',
  styleUrl: './data-table.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class DataTableComponent<T extends object> {
  private static readonly rowActionsColumnKey = '__rowActions';
  private static nextScrollHintId = 0;

  protected readonly scrollHintId = `data-table-scroll-hint-${DataTableComponent.nextScrollHintId++}`;

  readonly columns = input.required<readonly DataTableColumn<T>[]>();
  readonly rows = input.required<readonly T[]>();
  readonly filteredRowsTotal = input.required<number>();
  readonly overallRowsTotal = input.required<number>();
  readonly tableLabel = input('Data table');
  readonly tableEyebrow = input('Overview');
  readonly emptyMessage = input('No matching records found.');
  readonly pageSize = input(5);
  readonly pageSizeOptions = input<readonly number[]>([5, 10, 25]);
  readonly resetPageToken = input(0);
  readonly filterApplyMode = input<DataTableFilterMode>('instant');
  readonly showFilterControls = input(true);
  readonly showExport = input(true);
  readonly showPagination = input(true);
  readonly errorRowPredicate = input<((row: T) => boolean) | null>(null);
  readonly rowActions = input<readonly DataTableRowAction<T>[]>([]);

  readonly tableStateChange = output<DataTableState<T>>();
  readonly searchRequested = output<DataTableState<T>>();
  readonly exportRequested = output<DataTableExportRequest<T>>();
  readonly filtersCleared = output<void>();
  readonly cellButtonClicked = output<{ row: T; column: DataTableColumn<T> }>();
  readonly rowActionClicked = output<DataTableRowActionEvent<T>>();

  readonly draftFilterState = signal<Record<string, string>>({});
  readonly appliedFilterState = signal<Record<string, string>>({});
  readonly filtersVisible = signal(false);
  readonly sortState = signal<DataTableSortState>({
    active: '',
    direction: ''
  });
  readonly pageState = signal<DataTablePageState>({
    pageIndex: 0,
    pageSize: this.pageSize()
  });

  readonly displayedColumns = computed(() => {
    const columns: string[] = this.columns().map((column) => column.key);
    return this.rowActions().length > 0
      ? [...columns, DataTableComponent.rowActionsColumnKey]
      : columns;
  });
  readonly filteredRowsCount = computed(() => this.filteredRowsTotal());
  readonly overallRowsCount = computed(() => this.overallRowsTotal());
  readonly filterableColumns = computed(() =>
    this.columns().filter((column) => column.filter)
  );
  readonly hasPendingFilterChanges = computed(
    () => !areFilterStatesEqual(this.draftFilterState(), this.appliedFilterState())
  );
  readonly effectivePageIndex = computed(() => {
    const pageState = this.pageState();
    const totalPages = Math.max(1, Math.ceil(this.filteredRowsCount() / pageState.pageSize));

    return Math.min(pageState.pageIndex, totalPages - 1);
  });
  readonly tableState = computed<DataTableState<T>>(() => ({
    overallRowsTotal: this.overallRowsCount(),
    filteredRowsTotal: this.filteredRowsCount(),
    page: {
      pageIndex: this.effectivePageIndex(),
      pageSize: this.pageState().pageSize
    },
    sort: {
      ...this.sortState()
    },
    filters: {
      ...this.appliedFilterState()
    },
    draftFilters: {
      ...this.draftFilterState()
    },
    appliedFilters: {
      ...this.appliedFilterState()
    },
    exportableColumns: [
      ...this.columns().filter((column) => column.exportable !== false)
    ]
  }));

  constructor() {
    effect(() => {
      const defaultPageSize = this.pageSize();

      this.pageState.update((page) =>
        page.pageSize === defaultPageSize
          ? page
          : {
              pageIndex: 0,
              pageSize: defaultPageSize
            }
      );
    });

    effect(() => {
      this.resetPageToken();
      this.pageState.update((page) =>
        page.pageIndex === 0 ? page : { ...page, pageIndex: 0 }
      );
    });

    effect(() => {
      this.tableStateChange.emit(this.tableState());
    });
  }

  onSortChange(sort: Sort): void {
    this.sortState.set({
      active: sort.active,
      direction: sort.direction
    });
    this.pageState.update((page) => ({
      ...page,
      pageIndex: 0
    }));
  }

  isErrorRow(row: T): boolean {
    const predicate = this.errorRowPredicate();
    return predicate ? predicate(row) : false;
  }

  onPageChange(event: PageEvent): void {
    this.pageState.set({
      pageIndex: event.pageIndex,
      pageSize: event.pageSize
    });
  }

  onFilterValueChange(columnKey: string, value: string): void {
    const normalizedValue = value.trim();
    const nextDraftFilters = { ...this.draftFilterState() };

    if (normalizedValue.length === 0) {
      delete nextDraftFilters[columnKey];
    } else {
      nextDraftFilters[columnKey] = value;
    }

    this.draftFilterState.set(nextDraftFilters);

    if (this.filterApplyMode() === 'instant') {
      this.appliedFilterState.set(normalizeFilterState(nextDraftFilters));
      this.pageState.update((page) => ({
        ...page,
        pageIndex: 0
      }));
    }
  }

  clearFilters(): void {
    this.draftFilterState.set({});
    this.appliedFilterState.set({});
    this.pageState.update((page) => ({
      ...page,
      pageIndex: 0
    }));
    this.filtersCleared.emit();
  }

  toggleFiltersVisibility(): void {
    this.filtersVisible.update((isVisible) => !isVisible);
  }

  getFilterValue(columnKey: string): string {
    return this.draftFilterState()[columnKey] ?? '';
  }

  applySearchFilters(): void {
    if (this.filterApplyMode() !== 'search') {
      return;
    }

    this.appliedFilterState.set(normalizeFilterState(this.draftFilterState()));
    this.pageState.update((page) => ({
      ...page,
      pageIndex: 0
    }));
    this.searchRequested.emit(this.tableState());
  }

  onExportClick(): void {
    this.exportRequested.emit({
      scope: 'currentPage',
      columns: this.tableState().exportableColumns,
      rows: this.rows(),
      state: this.tableState()
    });
  }

  onCellButtonClick(row: T, column: DataTableColumn<T>): void {
    this.cellButtonClicked.emit({
      row,
      column
    });
  }

  onRowActionClick(row: T, action: DataTableRowAction<T>): void {
    if (action.disabledPredicate?.(row)) {
      return;
    }

    this.rowActionClicked.emit({ row, action });
  }

  getRowActionAriaLabel(row: T, action: DataTableRowAction<T>): string {
    return action.ariaLabelAccessor?.(row) ?? action.label;
  }

  isRowActionDisabled(row: T, action: DataTableRowAction<T>): boolean {
    return action.disabledPredicate?.(row) ?? false;
  }

  getCellAriaLabel(row: T, column: DataTableColumn<T>): string | null {
    return column.ariaLabelAccessor?.(row) ?? null;
  }

  getLinkHref(row: T, column: DataTableColumn<T>): string | null {
    return column.linkHrefAccessor?.(row) ?? null;
  }

  getLinkRoute(
    row: T,
    column: DataTableColumn<T>
  ): string | readonly (string | number)[] {
    return column.linkRouteAccessor?.(row) ?? '/';
  }

  getTooltip(row: T, column: DataTableColumn<T>): string | null {
    return column.tooltipAccessor?.(row) ?? null;
  }

  isCellButtonDisabled(row: T, column: DataTableColumn<T>): boolean {
    return column.buttonDisabledPredicate?.(row) ?? false;
  }

  renderCell(row: T, column: DataTableColumn<T>): string {
    const value = getColumnValue(row, column);
    const formattedValue = column.displayFormatter?.(value, row);

    if (formattedValue !== undefined) {
      return formattedValue;
    }

    return formatCellValue(value);
  }
}
