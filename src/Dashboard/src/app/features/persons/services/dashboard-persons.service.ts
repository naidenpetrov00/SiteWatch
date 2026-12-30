import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import {
  injectMutation,
  injectQuery,
  QueryClient
} from '@tanstack/angular-query-experimental';

import { buildApiUrl } from '../../../core/api/api-url';
import { DataTableState } from '../../../shared/data-table/data-table.types';
import { DashboardPerson } from '../models/dashboard-person.model';
import { DashboardPersonLookup } from '../models/dashboard-person-lookup.model';
import { DashboardCompanyPersonLookup } from '../models/dashboard-company-person-lookup.model';
import { DashboardPersonsResponse } from '../models/dashboard-persons-response.model';
import {
  CreateDashboardPersonRequest
} from '../models/create-dashboard-person-request.model';
import { DashboardPersonDetails } from '../models/dashboard-person-details.model';
import { UpdateDashboardPersonRequest } from '../models/update-dashboard-person-request.model';

interface CreateDashboardPersonResponse {
  id: string;
}

interface DashboardPersonsQueryState {
  pageIndex: number;
  pageSize: number;
  sortActive: string;
  sortDirection: string;
  appliedFilters: Readonly<Record<string, string>>;
}

const DEFAULT_QUERY_STATE: DashboardPersonsQueryState = {
  pageIndex: 0,
  pageSize: 50,
  sortActive: '',
  sortDirection: '',
  appliedFilters: {}
};

@Injectable({
  providedIn: 'root'
})
export class DashboardPersonsService {
  private readonly http = inject(HttpClient);
  private readonly queryClient = inject(QueryClient);
  private readonly queryState = signal<DashboardPersonsQueryState>(DEFAULT_QUERY_STATE);

  readonly dashboardPersonsQuery = injectQuery<DashboardPersonsResponse>(() => {
    const state = this.queryState();

    return {
      queryKey: ['persons', 'dashboard', this.queryKeyFromState(state)] as const,
      queryFn: async () =>
        firstValueFrom(
          this.http.get<DashboardPersonsResponse>(buildApiUrl('/dashboard/persons'), {
            params: this.buildQueryParams(state)
          })
        )
    };
  });

  readonly createPersonMutation = injectMutation<
    CreateDashboardPersonResponse,
    Error,
    CreateDashboardPersonRequest
  >(() => ({
    mutationKey: ['persons', 'create'],
    mutationFn: async (request: CreateDashboardPersonRequest) =>
      firstValueFrom(this.http.post<CreateDashboardPersonResponse>(buildApiUrl('/persons'), request)),
    onSuccess: async () => {
      await this.queryClient.invalidateQueries({
        queryKey: ['persons', 'dashboard']
      });
    }
  }));

  readonly updatePersonMutation = injectMutation<void, Error, UpdateDashboardPersonRequest>(() => ({
    mutationKey: ['persons', 'update'],
    mutationFn: async (request: UpdateDashboardPersonRequest) =>
      firstValueFrom(this.http.put<void>(buildApiUrl(`/persons/${request.id}`), request)),
    onSuccess: async (_data, request) => {
      await Promise.all([
        this.queryClient.invalidateQueries({
          queryKey: ['persons', 'dashboard']
        }),
        this.queryClient.invalidateQueries({
          queryKey: ['persons', 'detail', request.id],
          exact: true
        })
      ]);
    }
  }));

  readonly deletePersonMutation = injectMutation<void, Error, string>(() => ({
    mutationKey: ['persons', 'delete'],
    mutationFn: async (personId: string) =>
      firstValueFrom(this.http.delete<void>(buildApiUrl(`/persons/${personId}`))),
    onSuccess: async (_data, personId) => {
      await Promise.all([
        this.queryClient.invalidateQueries({
          queryKey: ['persons', 'dashboard']
        }),
        this.queryClient.invalidateQueries({
          queryKey: ['persons', 'detail', personId],
          exact: true
        })
      ]);
    }
  }));

  setTableState(state: DataTableState<DashboardPerson>): void {
    const nextState = this.toQueryState(state);

    if (this.areStatesEqual(this.queryState(), nextState)) {
      return;
    }

    this.queryState.set(nextState);
  }

  createPerson(request: CreateDashboardPersonRequest): Promise<CreateDashboardPersonResponse> {
    return this.createPersonMutation.mutateAsync(request);
  }

  deletePerson(personId: string): Promise<void> {
    return this.deletePersonMutation.mutateAsync(personId);
  }

  getPersonById(personId: string): Promise<DashboardPersonDetails> {
    return firstValueFrom(this.http.get<DashboardPersonDetails>(buildApiUrl(`/persons/${personId}`)));
  }

  searchSuppliers(searchTerm: string): Promise<readonly DashboardPersonLookup[]> {
    const normalizedSearchTerm = searchTerm.trim();

    if (normalizedSearchTerm.length === 0) {
      return Promise.resolve([]);
    }

    return firstValueFrom(
      this.http.get<readonly DashboardPersonLookup[]>(buildApiUrl('/dashboard/persons/search'), {
        params: new HttpParams().set('searchTerm', normalizedSearchTerm)
      })
    );
  }

  findByEik(eik: string): Promise<readonly DashboardPersonLookup[]> {
    return firstValueFrom(
      this.http.get<readonly DashboardPersonLookup[]>(buildApiUrl('/dashboard/persons/search'), {
        params: new HttpParams().set('exactEik', eik)
      })
    );
  }

  searchCompanies(
    searchTerm: string
  ): Promise<readonly DashboardCompanyPersonLookup[]> {
    const normalizedSearchTerm = searchTerm.trim();

    if (normalizedSearchTerm.length === 0) {
      return Promise.resolve([]);
    }

    return firstValueFrom(
      this.http.get<readonly DashboardCompanyPersonLookup[]>(
        buildApiUrl('/dashboard/persons/companies/search'),
        { params: new HttpParams().set('searchTerm', normalizedSearchTerm) }
      )
    );
  }

  updatePerson(request: UpdateDashboardPersonRequest): Promise<void> {
    return this.updatePersonMutation.mutateAsync(request);
  }

  private toQueryState(state: DataTableState<DashboardPerson>): DashboardPersonsQueryState {
    return {
      pageIndex: state.page.pageIndex,
      pageSize: state.page.pageSize,
      sortActive: state.sort.active,
      sortDirection: state.sort.direction,
      appliedFilters: { ...state.appliedFilters }
    };
  }

  private buildQueryParams(state: DashboardPersonsQueryState): HttpParams {
    let params = new HttpParams()
      .set('pageIndex', state.pageIndex)
      .set('pageSize', state.pageSize);

    if (state.sortActive.length > 0) {
      params = params.set('sortActive', state.sortActive);
    }

    if (state.sortDirection.length > 0) {
      params = params.set('sortDirection', state.sortDirection);
    }

    for (const [key, value] of Object.entries(this.normalizeFilters(state.appliedFilters))) {
      params = params.set(key, value);
    }

    return params;
  }

  private queryKeyFromState(state: DashboardPersonsQueryState): string {
    const normalizedFilters = Object.entries(this.normalizeFilters(state.appliedFilters))
      .sort(([leftKey], [rightKey]) => leftKey.localeCompare(rightKey));

    return JSON.stringify({
      pageIndex: state.pageIndex,
      pageSize: state.pageSize,
      sortActive: state.sortActive,
      sortDirection: state.sortDirection,
      appliedFilters: normalizedFilters
    });
  }

  private areStatesEqual(
    leftState: DashboardPersonsQueryState,
    rightState: DashboardPersonsQueryState
  ): boolean {
    if (
      leftState.pageIndex !== rightState.pageIndex ||
      leftState.pageSize !== rightState.pageSize ||
      leftState.sortActive !== rightState.sortActive ||
      leftState.sortDirection !== rightState.sortDirection
    ) {
      return false;
    }

    const leftFilters = this.normalizeFilters(leftState.appliedFilters);
    const rightFilters = this.normalizeFilters(rightState.appliedFilters);
    const leftKeys = Object.keys(leftFilters);
    const rightKeys = Object.keys(rightFilters);

    if (leftKeys.length !== rightKeys.length) {
      return false;
    }

    return leftKeys.every((key) => leftFilters[key] === rightFilters[key]);
  }

  private normalizeFilters(
    filters: Readonly<Record<string, string>>
  ): Record<string, string> {
    return Object.entries(filters).reduce<Record<string, string>>(
      (normalizedFilters, [key, value]) => {
        const normalizedValue = value.trim().toLowerCase();

        if (normalizedValue.length > 0) {
          normalizedFilters[key] = normalizedValue;
        }

        return normalizedFilters;
      },
      {}
    );
  }
}
