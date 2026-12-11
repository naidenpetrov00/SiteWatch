import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import {
  QueryClient,
  injectMutation,
  injectQuery
} from '@tanstack/angular-query-experimental';
import { firstValueFrom, fromEvent, takeUntil } from 'rxjs';

import { buildApiUrl } from '../../../core/api/api-url';
import { DataTableState } from '../../../shared/data-table/data-table.types';
import { RetailerListingsService } from '../../retailer-listings/services/retailer-listings.service';
import { DraftPricingReview, DraftPricingReviewRequest } from '../models/draft-price-review.models';
import {
  AddOfferActivityRequest,
  AddOfferPricingRetailerRequest,
  CreateOfferResponse,
  InitialProposalFields,
  InitialProposalReview,
  OfferActivityCandidate,
  OfferActivityCatalogNode,
  OfferDetails,
  OfferFinalizationReadiness,
  OfferManualItem,
  OfferManualItemInput,
  OfferOnlinePriceCollectionOptions,
  OfferOnlinePriceCollectionStartResponse,
  OfferProductCandidate,
  OfferProductLine,
  OfferPricingMatrix,
  OfferPricingProductRow,
  OfferRequirementIdentity,
  OfferRetailerPriceCell,
  OfferSiteIdentity,
  OfferSummary,
  RecordManualOfferPriceRequest,
  RemoveOfferActivityRequest,
  SelectOfferRequirementProductRequest,
  SelectOfferProductPriceRequest,
  SiteOffersResponse,
  StartOfferOnlinePriceCollectionRequest,
  UpdateOfferActivityMeasurementsRequest,
  UpdateOfferActivitySectionPricingRequest,
  UpdateOfferDiscountsRequest,
  UpdateOfferMetadataRequest
} from '../models/offer.models';
import {
  RetailerPriceCollectionRunSummary,
  isPriceCollectionRunUnfinished
} from '../../retailers/models/retailer-price-collection.models';

interface SiteOffersQueryState {
  pageIndex: number;
  pageSize: number;
  sortActive: string;
  sortDirection: string;
  appliedFilters: Readonly<Record<string, string>>;
}

interface OfferRouteIdentity {
  siteId: string;
  offerId: string;
}

interface OfferCatalogRouteIdentity extends OfferRouteIdentity {
  searchTerm: string;
}

interface SaveOfferManualItemRequest extends OfferRouteIdentity {
  item: OfferManualItemInput;
  itemId?: string;
}

interface RemoveOfferManualItemRequest extends OfferRouteIdentity {
  itemId: string;
}

interface OfferActivityCreatedResponse {
  id: string;
}

const DEFAULT_QUERY_STATE: SiteOffersQueryState = {
  pageIndex: 0,
  pageSize: 50,
  sortActive: '',
  sortDirection: '',
  appliedFilters: {}
};

@Injectable({ providedIn: 'root' })
export class OffersService {
  private readonly http = inject(HttpClient);
  private readonly queryClient = inject(QueryClient);
  private readonly retailerListingsService = inject(RetailerListingsService);
  private readonly listSiteId = signal('');
  private readonly detailRoute = signal<OfferRouteIdentity>({
    siteId: '',
    offerId: ''
  });
  private readonly catalogRoute = signal<OfferCatalogRouteIdentity>({
    siteId: '',
    offerId: '',
    searchTerm: ''
  });
  private readonly queryState = signal<SiteOffersQueryState>(DEFAULT_QUERY_STATE);

  readonly siteQuery = injectQuery<OfferSiteIdentity>(() => {
    const siteId = this.listSiteId();
    return {
      queryKey: ['sites', 'dashboard', 'detail', siteId] as const,
      queryFn: () =>
        firstValueFrom(
          this.http.get<OfferSiteIdentity>(buildApiUrl(`/dashboard/sites/${siteId}`))
        ),
      enabled: siteId.length > 0
    };
  });

  readonly siteOffersQuery = injectQuery<SiteOffersResponse>(() => {
    const siteId = this.listSiteId();
    const state = this.queryState();
    return {
      queryKey: [
        'offers',
        'site',
        siteId,
        'list',
        this.queryKeyFromState(state)
      ] as const,
      queryFn: () =>
        firstValueFrom(
          this.http.get<SiteOffersResponse>(
            buildApiUrl(`/sites/${siteId}/offers`),
            { params: this.buildQueryParams(state) }
          )
        ),
      enabled: siteId.length > 0
    };
  });

  readonly offerDetailsQuery = injectQuery<OfferDetails>(() => {
    const route = this.detailRoute();
    return {
      queryKey: this.detailsQueryKey(route.siteId, route.offerId),
      queryFn: () => this.fetchOffer(route.siteId, route.offerId),
      enabled: route.siteId.length > 0 && route.offerId.length > 0
    };
  });

  readonly finalizationReadinessQuery = injectQuery<OfferFinalizationReadiness>(() => {
    const route = this.detailRoute();
    return {
      queryKey: this.readinessQueryKey(route.siteId, route.offerId),
      queryFn: () =>
        firstValueFrom(
          this.http.get<OfferFinalizationReadiness>(
            buildApiUrl(`/sites/${route.siteId}/offers/${route.offerId}/readiness`)
          )
        ),
      enabled: route.siteId.length > 0 && route.offerId.length > 0
    };
  });

  readonly pricingMatrixQuery = injectQuery<OfferPricingMatrix>(() => {
    const route = this.detailRoute();
    return {
      queryKey: this.pricingQueryKey(route.siteId, route.offerId),
      queryFn: () =>
        firstValueFrom(
          this.http.get<OfferPricingMatrix>(
            buildApiUrl(`/sites/${route.siteId}/offers/${route.offerId}/pricing`)
          )
        ),
      enabled: route.siteId.length > 0 && route.offerId.length > 0
    };
  });

  private readonly pausedOnlineOptions = signal<ReadonlyMap<string, { issuing: boolean }>>(new Map());

  readonly onlinePriceCollectionOptionsQuery = injectQuery<
    OfferOnlinePriceCollectionOptions
  >(() => {
    const route = this.detailRoute();
    return {
      queryKey: this.onlineCollectionOptionsKey(route.siteId, route.offerId),
      queryFn: ({ signal }) => {
        if (signal.aborted || !this.canLoadOnlinePriceOptions(route)) {
          return Promise.reject(new Error('Online price options are unavailable while this offer is being issued.'));
        }
        return firstValueFrom(this.http.get<OfferOnlinePriceCollectionOptions>(
          buildApiUrl(`/sites/${route.siteId}/offers/${route.offerId}/pricing/online-price-collections/options`)
        ).pipe(takeUntil(fromEvent(signal, 'abort'))));
      },
      enabled: this.canLoadOnlinePriceOptions()
    };
  });

  readonly onlinePriceCollectionRunsQuery = injectQuery<
    readonly RetailerPriceCollectionRunSummary[]
  >(() => {
    const route = this.detailRoute();
    return {
      queryKey: this.onlineCollectionRunsKey(route.siteId, route.offerId),
      queryFn: () => firstValueFrom(
        this.http.get<readonly RetailerPriceCollectionRunSummary[]>(
          buildApiUrl(
            `/sites/${route.siteId}/offers/${route.offerId}/pricing/online-price-collection-runs`
          )
        )
      ),
      enabled: route.siteId.length > 0 && route.offerId.length > 0,
      refetchInterval: (query) =>
        query.state.data?.some(isPriceCollectionRunUnfinished) ? 3000 : false
    };
  });

  readonly activityCatalogQuery = injectQuery<
    readonly OfferActivityCatalogNode[]
  >(() => {
    const route = this.catalogRoute();
    return {
      queryKey: [
        'offers',
        'site',
        route.siteId,
        'detail',
        route.offerId,
        'activity-catalog',
        route.searchTerm
      ] as const,
      queryFn: () => {
        let params = new HttpParams();
        if (route.searchTerm) {
          params = params.set('searchTerm', route.searchTerm);
        }
        return firstValueFrom(
          this.http.get<readonly OfferActivityCatalogNode[]>(
            buildApiUrl(
              `/sites/${route.siteId}/offers/${route.offerId}/activity-catalog`
            ),
            { params }
          )
        );
      },
      enabled: route.siteId.length > 0 && route.offerId.length > 0
    };
  });

  readonly createOfferMutation = injectMutation<
    CreateOfferResponse,
    Error,
    string
  >(() => ({
    mutationKey: ['offers', 'create'],
    mutationFn: (siteId) =>
      firstValueFrom(
        this.http.post<CreateOfferResponse>(
          buildApiUrl(`/sites/${siteId}/offers`),
          {}
        )
      ),
    onSuccess: async (_, siteId) => this.invalidateSiteOffers(siteId)
  }));

  readonly updateOfferMutation = injectMutation<
    void,
    Error,
    UpdateOfferMetadataRequest
  >(() => ({
    mutationKey: ['offers', 'update'],
    mutationFn: ({ siteId, offerId, title, notes }) =>
      firstValueFrom(
        this.http.put<void>(
          buildApiUrl(`/sites/${siteId}/offers/${offerId}`),
          { title, notes }
        )
      ),
    onSuccess: async (_, request) => this.invalidateSiteOffers(request.siteId)
  }));

  readonly finalizeOfferMutation = injectMutation<void, Error, OfferRouteIdentity & {
    reviewVersion: string;
    proposalFields?: InitialProposalFields;
  }>(
    () => ({
      mutationKey: ['offers', 'finalize'],
      mutationFn: ({ siteId, offerId, reviewVersion, proposalFields }) =>
        firstValueFrom(
          this.http.patch<void>(
            buildApiUrl(`/sites/${siteId}/offers/${offerId}/finalize`),
            { reviewVersion, proposalFields }
          )
        ),
      onSettled: async (_, __, request) =>
        this.invalidateOfferWorkspace(request.siteId, request.offerId)
    })
  );

  readonly archiveOfferMutation = injectMutation<void, Error, OfferRouteIdentity>(
    () => ({
      mutationKey: ['offers', 'archive'],
      mutationFn: ({ siteId, offerId }) =>
        firstValueFrom(
          this.http.patch<void>(
            buildApiUrl(`/sites/${siteId}/offers/${offerId}/archive`),
            {}
          )
        ),
      onSuccess: async (_, request) => this.invalidateSiteOffers(request.siteId)
    })
  );

  readonly addActivityMutation = injectMutation<
    OfferActivityCreatedResponse,
    Error,
    AddOfferActivityRequest
  >(() => ({
    mutationKey: ['offers', 'activity', 'add'],
    mutationFn: ({ siteId, offerId, activityId, sectionMeasurements }) =>
      firstValueFrom(
        this.http.post<OfferActivityCreatedResponse>(
          buildApiUrl(`/sites/${siteId}/offers/${offerId}/activities`),
          { activityId, sectionMeasurements }
        )
      ),
    onSuccess: async (_, request) =>
      this.invalidateOfferWorkspace(request.siteId, request.offerId)
  }));

  readonly removeActivityMutation = injectMutation<
    void,
    Error,
    RemoveOfferActivityRequest
  >(() => ({
    mutationKey: ['offers', 'activity', 'remove'],
    mutationFn: ({ siteId, offerId, offerActivityId }) =>
      firstValueFrom(
        this.http.delete<void>(
          buildApiUrl(
            `/sites/${siteId}/offers/${offerId}/activities/${offerActivityId}`
          )
        )
      ),
    onSuccess: async (_, request) =>
      this.invalidateOfferWorkspace(request.siteId, request.offerId)
  }));

  readonly saveManualItemMutation = injectMutation<
    OfferManualItem | void,
    Error,
    SaveOfferManualItemRequest
  >(() => ({
    mutationKey: ['offers', 'manual-item', 'save'],
    mutationFn: ({ siteId, offerId, itemId, item }) => {
      const path = `/sites/${siteId}/offers/${offerId}/manual-items`;
      return itemId
        ? firstValueFrom(this.http.put<void>(buildApiUrl(`${path}/${itemId}`), item))
        : firstValueFrom(this.http.post<OfferManualItem>(buildApiUrl(path), item));
    },
    onSuccess: (_, { siteId, offerId }) => this.invalidateOfferWorkspace(siteId, offerId)
  }));

  readonly removeManualItemMutation = injectMutation<void, Error, RemoveOfferManualItemRequest>(() => ({
    mutationKey: ['offers', 'manual-item', 'remove'],
    mutationFn: ({ siteId, offerId, itemId }) => firstValueFrom(this.http.delete<void>(
      buildApiUrl(`/sites/${siteId}/offers/${offerId}/manual-items/${itemId}`)
    )),
    onSuccess: (_, { siteId, offerId }) => this.invalidateOfferWorkspace(siteId, offerId)
  }));

  readonly updateMeasurementsMutation = injectMutation<
    void,
    Error,
    UpdateOfferActivityMeasurementsRequest
  >(() => ({
    mutationKey: ['offers', 'activity', 'measurements'],
    mutationFn: ({ siteId, offerId, offerActivityId, sectionMeasurements }) =>
      firstValueFrom(
        this.http.put<void>(
          buildApiUrl(
            `/sites/${siteId}/offers/${offerId}/activities/${offerActivityId}/section-measurements`
          ),
          { sectionMeasurements }
        )
      ),
    onSuccess: async (_, request) =>
      this.invalidateOfferWorkspace(request.siteId, request.offerId)
  }));

  readonly updateActivityPricingMutation = injectMutation<
    void,
    Error,
    UpdateOfferActivitySectionPricingRequest
  >(() => ({
    mutationKey: ['offers', 'activity', 'pricing'],
    mutationFn: ({ siteId, offerId, offerActivityId, sectionPricing }) =>
      firstValueFrom(
        this.http.put<void>(
          buildApiUrl(
            `/sites/${siteId}/offers/${offerId}/activities/${offerActivityId}/section-pricing`
          ),
          { sectionPricing }
        )
      ),
    onSuccess: async (_, request) =>
      this.invalidateOfferWorkspace(request.siteId, request.offerId)
  }));

  readonly selectRequirementProductMutation = injectMutation<
    OfferProductLine,
    Error,
    SelectOfferRequirementProductRequest
  >(() => ({
    mutationKey: ['offers', 'requirement', 'product', 'select'],
    mutationFn: ({ siteId, offerId, offerRequirementId, productId }) =>
      firstValueFrom(
        this.http.put<OfferProductLine>(
          buildApiUrl(
            `/sites/${siteId}/offers/${offerId}/requirements/${offerRequirementId}/product-line`
          ),
          { productId }
        )
      ),
    onSuccess: async (_, request) =>
      this.invalidateAndRefetchOfferProductState(request.siteId, request.offerId)
  }));

  readonly clearRequirementProductMutation = injectMutation<
    void,
    Error,
    OfferRequirementIdentity
  >(() => ({
    mutationKey: ['offers', 'requirement', 'product', 'clear'],
    mutationFn: ({ siteId, offerId, offerRequirementId }) =>
      firstValueFrom(
        this.http.delete<void>(
          buildApiUrl(
            `/sites/${siteId}/offers/${offerId}/requirements/${offerRequirementId}/product-line`
          )
        )
      ),
    onSuccess: async (_, request) =>
      this.invalidateAndRefetchOfferProductState(request.siteId, request.offerId)
  }));

  readonly updateDiscountsMutation = injectMutation<
    void,
    Error,
    UpdateOfferDiscountsRequest
  >(() => ({
    mutationKey: ['offers', 'discounts', 'update'],
    mutationFn: ({
      siteId,
      offerId,
      activityDiscountPercentage,
      productDiscountPercentage
    }) =>
      firstValueFrom(
        this.http.put<void>(
          buildApiUrl(`/sites/${siteId}/offers/${offerId}/discounts`),
          { activityDiscountPercentage, productDiscountPercentage }
        )
      ),
    onSuccess: async (_, request) =>
      this.invalidateOfferWorkspace(request.siteId, request.offerId)
  }));

  readonly addPricingRetailerMutation = injectMutation<
    OfferPricingMatrix,
    Error,
    AddOfferPricingRetailerRequest
  >(() => ({
    mutationKey: ['offers', 'pricing', 'retailer', 'add'],
    mutationFn: ({ siteId, offerId, retailerId }) =>
      firstValueFrom(
        this.http.post<OfferPricingMatrix>(
          buildApiUrl(`/sites/${siteId}/offers/${offerId}/pricing/retailers`),
          { retailerId }
        )
      ),
    onSuccess: async (matrix, request) => {
      this.queryClient.setQueryData(
        this.pricingQueryKey(request.siteId, request.offerId),
        matrix
      );
      await this.invalidateOfferPricingMutation(request.siteId, request.offerId);
    }
  }));

  readonly removePricingRetailerMutation = injectMutation<
    void,
    Error,
    AddOfferPricingRetailerRequest
  >(() => ({
    mutationKey: ['offers', 'pricing', 'retailer', 'remove'],
    mutationFn: ({ siteId, offerId, retailerId }) =>
      firstValueFrom(
        this.http.delete<void>(
          buildApiUrl(
            `/sites/${siteId}/offers/${offerId}/pricing/retailers/${retailerId}`
          )
        )
      ),
    onSuccess: async (_, request) =>
      this.invalidateOfferPricingMutation(request.siteId, request.offerId)
  }));

  readonly recordManualPriceMutation = injectMutation<
    OfferRetailerPriceCell,
    Error,
    RecordManualOfferPriceRequest
  >(() => ({
    mutationKey: ['offers', 'pricing', 'price', 'manual'],
    mutationFn: ({
      siteId,
      offerId,
      offerProductLineId,
      retailerId,
      amount,
      basis,
      productUrl,
      retailerProductCode
    }) =>
      firstValueFrom(
        this.http.put<OfferRetailerPriceCell>(
          buildApiUrl(
            `/sites/${siteId}/offers/${offerId}/pricing/products/${offerProductLineId}/retailers/${retailerId}/current-price`
          ),
          { amount, basis, productUrl, retailerProductCode }
        )
      ),
    onSuccess: async (cell, request) => {
      this.patchPricingCell(request.siteId, request.offerId, cell);
      await this.retailerListingsService.invalidatePair(
        request.productId,
        request.retailerId
      );
      await this.invalidateOfferPricingMutation(request.siteId, request.offerId);
    }
  }));

  readonly selectProductPriceMutation = injectMutation<
    OfferPricingProductRow,
    Error,
    SelectOfferProductPriceRequest
  >(() => ({
    mutationKey: ['offers', 'pricing', 'selection', 'set'],
    mutationFn: ({
      siteId,
      offerId,
      offerProductLineId,
      retailerId,
      observationId
    }) =>
      firstValueFrom(
        this.http.put<OfferPricingProductRow>(
          buildApiUrl(
            `/sites/${siteId}/offers/${offerId}/pricing/products/${offerProductLineId}/selection`
          ),
          { retailerId, observationId }
        )
      ),
    onSuccess: async (row, request) => {
      this.patchPricingRow(request.siteId, request.offerId, row);
      await this.invalidateOfferPricingMutation(request.siteId, request.offerId);
    }
  }));

  readonly clearProductPriceMutation = injectMutation<
    void,
    Error,
    Omit<SelectOfferProductPriceRequest, 'retailerId' | 'observationId'>
  >(() => ({
    mutationKey: ['offers', 'pricing', 'selection', 'clear'],
    mutationFn: ({ siteId, offerId, offerProductLineId }) =>
      firstValueFrom(
        this.http.delete<void>(
          buildApiUrl(
            `/sites/${siteId}/offers/${offerId}/pricing/products/${offerProductLineId}/selection`
          )
        )
      ),
    onSuccess: async (_, request) =>
      this.invalidateOfferPricingMutation(request.siteId, request.offerId)
  }));

  readonly startOnlinePriceCollectionMutation = injectMutation<
    OfferOnlinePriceCollectionStartResponse,
    Error,
    StartOfferOnlinePriceCollectionRequest
  >(() => ({
    mutationKey: ['offers', 'pricing', 'online-price-collection', 'start'],
    mutationFn: ({ siteId, offerId, companyPersonIds }) => firstValueFrom(
      this.http.post<OfferOnlinePriceCollectionStartResponse>(
        buildApiUrl(
          `/sites/${siteId}/offers/${offerId}/pricing/online-price-collection-runs`
        ),
        { companyPersonIds }
      )
    ),
    onSuccess: async (_, request) => {
      await Promise.all([
        this.queryClient.invalidateQueries({
          queryKey: this.onlineCollectionRunsKey(request.siteId, request.offerId),
          exact: true
        }),
        this.queryClient.invalidateQueries({
          queryKey: this.onlineCollectionOptionsKey(request.siteId, request.offerId),
          exact: true
        }),
        this.queryClient.invalidateQueries({
          queryKey: this.readinessQueryKey(request.siteId, request.offerId),
          exact: true
        })
      ]);
    }
  }));

  configureList(siteId: string): void {
    if (this.listSiteId() !== siteId) {
      this.listSiteId.set(siteId);
      this.queryState.set(DEFAULT_QUERY_STATE);
    }
  }

  configureDetails(siteId: string, offerId: string): void {
    const current = this.detailRoute();
    if (current.siteId !== siteId || current.offerId !== offerId) {
      this.detailRoute.set({ siteId, offerId });
    }
  }

  configureActivityCatalog(
    siteId: string,
    offerId: string,
    searchTerm: string
  ): void {
    const normalizedSearchTerm = searchTerm.trim();
    const current = this.catalogRoute();
    if (
      current.siteId !== siteId ||
      current.offerId !== offerId ||
      current.searchTerm !== normalizedSearchTerm
    ) {
      this.catalogRoute.set({
        siteId,
        offerId,
        searchTerm: normalizedSearchTerm
      });
    }
  }

  setTableState(state: DataTableState<OfferSummary>): void {
    const nextState: SiteOffersQueryState = {
      pageIndex: state.page.pageIndex,
      pageSize: state.page.pageSize,
      sortActive: state.sort.active,
      sortDirection: state.sort.direction,
      appliedFilters: { ...state.appliedFilters }
    };
    if (this.queryKeyFromState(this.queryState()) !== this.queryKeyFromState(nextState)) {
      this.queryState.set(nextState);
    }
  }

  createOffer(siteId: string): Promise<CreateOfferResponse> {
    return this.createOfferMutation.mutateAsync(siteId);
  }

  updateOffer(request: UpdateOfferMetadataRequest): Promise<void> {
    return this.updateOfferMutation.mutateAsync(request);
  }

  finalizeOffer(siteId: string, offerId: string, reviewVersion: string, proposalFields?: InitialProposalFields): Promise<void> {
    return this.finalizeOfferMutation.mutateAsync({ siteId, offerId, reviewVersion, proposalFields });
  }

  reviewInitialProposal(siteId: string, offerId: string, fields: InitialProposalFields): Promise<InitialProposalReview> {
    return firstValueFrom(this.http.post<InitialProposalReview>(
      buildApiUrl(`/sites/${siteId}/offers/${offerId}/proposal-review`), fields
    ));
  }

  fetchReadiness(siteId: string, offerId: string): Promise<OfferFinalizationReadiness> {
    return firstValueFrom(this.http.get<OfferFinalizationReadiness>(
      buildApiUrl(`/sites/${siteId}/offers/${offerId}/readiness`)
    ));
  }

  async fetchOffer(siteId: string, offerId: string): Promise<OfferDetails> {
    const key = `${siteId}/${offerId}`;
    const pause = this.pausedOnlineOptions().get(key);
    const offer = await firstValueFrom(this.http.get<OfferDetails>(buildApiUrl(`/sites/${siteId}/offers/${offerId}`)));
    if (pause && !pause.issuing && pause === this.pausedOnlineOptions().get(key)) {
      this.queryClient.setQueryData(this.detailsQueryKey(siteId, offerId), offer);
      this.pausedOnlineOptions.update(pauses => {
        const remaining = new Map(pauses);
        remaining.delete(key);
        return remaining;
      });
    }
    return offer;
  }

  refreshOfferList(siteId: string): Promise<void> {
    return this.queryClient.invalidateQueries({ queryKey: ['offers', 'site', siteId, 'list'] });
  }

  refreshOfferWorkspace(siteId: string, offerId: string): Promise<void> {
    return this.invalidateOfferWorkspace(siteId, offerId);
  }

  reviewDraftPricing(siteId: string, offerId: string, request: DraftPricingReviewRequest): Promise<DraftPricingReview> {
    return firstValueFrom(this.http.post<DraftPricingReview>(
      buildApiUrl(`/sites/${siteId}/offers/${offerId}/pricing/comparison`), request
    ));
  }

  async applyDraftPricing(
    siteId: string, offerId: string, review: DraftPricingReviewRequest, previewToken: string
  ): Promise<void> {
    await firstValueFrom(this.http.put<void>(
      buildApiUrl(`/sites/${siteId}/offers/${offerId}/pricing/comparison`), { review, previewToken }
    ));
    await this.invalidateOfferPricingMutation(siteId, offerId);
  }

  archiveOffer(siteId: string, offerId: string): Promise<void> {
    return this.archiveOfferMutation.mutateAsync({ siteId, offerId });
  }

  getActivityCandidate(
    siteId: string,
    offerId: string,
    activityId: string
  ): Promise<OfferActivityCandidate> {
    return firstValueFrom(
      this.http.get<OfferActivityCandidate>(
        buildApiUrl(
          `/sites/${siteId}/offers/${offerId}/activity-catalog/${activityId}`
        )
      )
    );
  }

  getRequirementProductCandidates(
    siteId: string,
    offerId: string,
    offerRequirementId: string,
    searchTerm: string
  ): Promise<readonly OfferProductCandidate[]> {
    const normalizedSearchTerm = searchTerm.trim();
    const params = normalizedSearchTerm
      ? new HttpParams().set('searchTerm', normalizedSearchTerm)
      : undefined;
    return firstValueFrom(
      this.http.get<readonly OfferProductCandidate[]>(
        buildApiUrl(
          `/sites/${siteId}/offers/${offerId}/requirements/${offerRequirementId}/product-candidates`
        ),
        { params }
      )
    );
  }

  addActivity(
    request: AddOfferActivityRequest
  ): Promise<OfferActivityCreatedResponse> {
    return this.addActivityMutation.mutateAsync(request);
  }

  removeActivity(request: RemoveOfferActivityRequest): Promise<void> {
    return this.removeActivityMutation.mutateAsync(request);
  }

  updateActivityMeasurements(
    request: UpdateOfferActivityMeasurementsRequest
  ): Promise<void> {
    return this.updateMeasurementsMutation.mutateAsync(request);
  }

  updateActivitySectionPricing(
    request: UpdateOfferActivitySectionPricingRequest
  ): Promise<void> {
    return this.updateActivityPricingMutation.mutateAsync(request);
  }

  selectRequirementProduct(
    request: SelectOfferRequirementProductRequest
  ): Promise<OfferProductLine> {
    return this.selectRequirementProductMutation.mutateAsync(request);
  }

  clearRequirementProduct(request: OfferRequirementIdentity): Promise<void> {
    return this.clearRequirementProductMutation.mutateAsync(request);
  }

  updateDiscounts(request: UpdateOfferDiscountsRequest): Promise<void> {
    return this.updateDiscountsMutation.mutateAsync(request);
  }

  addPricingRetailer(
    request: AddOfferPricingRetailerRequest
  ): Promise<OfferPricingMatrix> {
    return this.addPricingRetailerMutation.mutateAsync(request);
  }

  removePricingRetailer(request: AddOfferPricingRetailerRequest): Promise<void> {
    return this.removePricingRetailerMutation.mutateAsync(request);
  }

  recordManualPrice(
    request: RecordManualOfferPriceRequest
  ): Promise<OfferRetailerPriceCell> {
    return this.recordManualPriceMutation.mutateAsync(request);
  }

  selectProductPrice(
    request: SelectOfferProductPriceRequest
  ): Promise<OfferPricingProductRow> {
    return this.selectProductPriceMutation.mutateAsync(request);
  }

  clearProductPrice(
    request: Omit<SelectOfferProductPriceRequest, 'retailerId' | 'observationId'>
  ): Promise<void> {
    return this.clearProductPriceMutation.mutateAsync(request);
  }

  startOnlinePriceCollection(
    request: StartOfferOnlinePriceCollectionRequest
  ): Promise<OfferOnlinePriceCollectionStartResponse> {
    return this.startOnlinePriceCollectionMutation.mutateAsync(request);
  }

  async refreshOnlinePriceCollectionOptions(): Promise<void> {
    if (this.canLoadOnlinePriceOptions()) await this.onlinePriceCollectionOptionsQuery.refetch();
  }

  private canLoadOnlinePriceOptions({ siteId, offerId } = this.detailRoute()): boolean {
    const offer = this.offerDetailsQuery.data();
    return !!siteId && !!offerId && offer?.id === offerId && offer.siteId === siteId && offer.status === 'Draft'
      && !this.pausedOnlineOptions().has(`${siteId}/${offerId}`);
  }

  async pauseOnlinePriceOptions(siteId: string, offerId: string): Promise<void> {
    this.pausedOnlineOptions.update(pauses => new Map(pauses).set(`${siteId}/${offerId}`, { issuing: true }));
    await this.queryClient.cancelQueries({ queryKey: this.onlineCollectionOptionsKey(siteId, offerId), exact: true });
  }

  async reconcileOnlinePriceOptions(siteId: string, offerId: string): Promise<void> {
    const key = `${siteId}/${offerId}`;
    const pause = this.pausedOnlineOptions().get(key);
    const offer = await this.fetchOffer(siteId, offerId).catch(() => null);
    if (!pause || pause !== this.pausedOnlineOptions().get(key)) return;
    if (offer) this.queryClient.setQueryData(this.detailsQueryKey(siteId, offerId), offer);
    this.pausedOnlineOptions.update(pauses => {
      const remaining = new Map(pauses);
      if (offer) remaining.delete(key);
      else remaining.set(key, { issuing: false });
      return remaining;
    });
  }

  async refreshPricingAfterListingMetadata(
    siteId: string,
    offerId: string
  ): Promise<void> {
    await Promise.all([
      this.queryClient.invalidateQueries({
        queryKey: this.pricingQueryKey(siteId, offerId),
        exact: true
      }),
      this.queryClient.invalidateQueries({
        queryKey: this.onlineCollectionOptionsKey(siteId, offerId),
        exact: true
      })
    ]);
  }

  async refreshPricesAfterCollection(siteId: string, offerId: string): Promise<void> {
    await Promise.all([
      this.queryClient.invalidateQueries({
        queryKey: this.pricingQueryKey(siteId, offerId),
        exact: true
      }),
      this.queryClient.invalidateQueries({
        queryKey: this.readinessQueryKey(siteId, offerId),
        exact: true
      })
    ]);
  }

  async refreshRevisionCopy(siteId: string, offerId: string): Promise<void> {
    const keys = [
      this.detailsQueryKey(siteId, offerId),
      this.pricingQueryKey(siteId, offerId),
      this.readinessQueryKey(siteId, offerId),
      this.onlineCollectionOptionsKey(siteId, offerId),
      this.onlineCollectionRunsKey(siteId, offerId)
    ];
    // Drop cached Draft data immediately and refetch active workspace queries.
    await Promise.all(keys.map(queryKey => this.queryClient.resetQueries({ queryKey, exact: true })));
  }

  private async invalidateSiteOffers(siteId: string): Promise<void> {
    await this.queryClient.invalidateQueries({
      queryKey: ['offers', 'site', siteId]
    });
  }

  private async invalidateOfferWorkspace(
    siteId: string,
    offerId: string
  ): Promise<void> {
    await Promise.all([
      this.queryClient.invalidateQueries({
        queryKey: ['offers', 'site', siteId, 'detail', offerId]
      }),
      this.queryClient.invalidateQueries({
        queryKey: ['offers', 'site', siteId, 'list']
      }),
      this.queryClient.invalidateQueries({
        queryKey: this.pricingQueryKey(siteId, offerId),
        exact: true
      }),
      this.queryClient.invalidateQueries({
        queryKey: this.readinessQueryKey(siteId, offerId),
        exact: true
      }),
      this.queryClient.invalidateQueries({
        queryKey: this.onlineCollectionOptionsKey(siteId, offerId),
        exact: true
      })
    ]);
  }

  private async invalidateOfferPricingMutation(
    siteId: string,
    offerId: string
  ): Promise<void> {
    await Promise.all([
      this.queryClient.invalidateQueries({
        queryKey: this.pricingQueryKey(siteId, offerId),
        exact: true
      }),
      this.queryClient.invalidateQueries({
        queryKey: ['offers', 'site', siteId, 'detail', offerId],
        exact: true
      }),
      this.queryClient.invalidateQueries({
        queryKey: ['offers', 'site', siteId, 'list']
      }),
      this.queryClient.invalidateQueries({
        queryKey: this.readinessQueryKey(siteId, offerId),
        exact: true
      }),
      this.queryClient.invalidateQueries({
        queryKey: this.onlineCollectionOptionsKey(siteId, offerId),
        exact: true
      })
    ]);
  }

  private async invalidateAndRefetchOfferProductState(
    siteId: string,
    offerId: string
  ): Promise<void> {
    await Promise.all([
      this.queryClient.invalidateQueries({
        queryKey: ['offers', 'site', siteId, 'detail', offerId],
        exact: true,
        refetchType: 'none'
      }),
      this.queryClient.invalidateQueries({
        queryKey: this.pricingQueryKey(siteId, offerId),
        exact: true,
        refetchType: 'none'
      }),
      this.queryClient.invalidateQueries({
        queryKey: this.readinessQueryKey(siteId, offerId),
        exact: true,
        refetchType: 'none'
      }),
      this.queryClient.invalidateQueries({
        queryKey: ['offers', 'site', siteId, 'list']
      }),
      this.queryClient.invalidateQueries({
        queryKey: this.onlineCollectionOptionsKey(siteId, offerId),
        exact: true
      })
    ]);
    await Promise.all([
      this.queryClient.refetchQueries({
        queryKey: ['offers', 'site', siteId, 'detail', offerId],
        exact: true
      }),
      this.queryClient.refetchQueries({
        queryKey: this.pricingQueryKey(siteId, offerId),
        exact: true
      }),
      this.queryClient.refetchQueries({
        queryKey: this.readinessQueryKey(siteId, offerId),
        exact: true
      })
    ]);
  }

  private patchPricingCell(
    siteId: string,
    offerId: string,
    cell: OfferRetailerPriceCell
  ): void {
    this.queryClient.setQueryData<OfferPricingMatrix>(
      this.pricingQueryKey(siteId, offerId),
      (matrix) =>
        matrix
          ? {
              ...matrix,
              products: matrix.products.map((row) =>
                row.offerProductLineId === cell.offerProductLineId
                  ? {
                      ...row,
                      retailerPrices: row.retailerPrices.map((current) =>
                        current.retailerId === cell.retailerId ? cell : current
                      )
                    }
                  : row
              )
            }
          : matrix
    );
  }

  private patchPricingRow(
    siteId: string,
    offerId: string,
    row: OfferPricingProductRow
  ): void {
    this.queryClient.setQueryData<OfferPricingMatrix>(
      this.pricingQueryKey(siteId, offerId),
      (matrix) =>
        matrix
          ? {
              ...matrix,
              products: matrix.products.map((current) =>
                current.offerProductLineId === row.offerProductLineId
                  ? row
                  : current
              )
            }
          : matrix
    );
  }

  private detailsQueryKey(siteId: string, offerId: string) {
    return ['offers', 'site', siteId, 'detail', offerId] as const;
  }

  private readinessQueryKey(siteId: string, offerId: string) {
    return ['offers', 'site', siteId, 'readiness', offerId] as const;
  }

  private pricingQueryKey(siteId: string, offerId: string) {
    return ['offers', 'site', siteId, 'pricing', offerId] as const;
  }

  private onlineCollectionOptionsKey(siteId: string, offerId: string) {
    return ['offers', 'site', siteId, 'online-price-collection-options', offerId] as const;
  }

  private onlineCollectionRunsKey(siteId: string, offerId: string) {
    return ['offers', 'site', siteId, 'online-price-collection-runs', offerId] as const;
  }

  private buildQueryParams(state: SiteOffersQueryState): HttpParams {
    let params = new HttpParams()
      .set('pageIndex', state.pageIndex)
      .set('pageSize', state.pageSize);
    if (state.sortActive) {
      params = params.set('sortActive', state.sortActive);
    }
    if (state.sortDirection) {
      params = params.set('sortDirection', state.sortDirection);
    }
    for (const [key, value] of Object.entries(
      this.normalizeFilters(state.appliedFilters)
    )) {
      params = params.set(key, value);
    }
    return params;
  }

  private queryKeyFromState(state: SiteOffersQueryState): string {
    return JSON.stringify({
      pageIndex: state.pageIndex,
      pageSize: state.pageSize,
      sortActive: state.sortActive,
      sortDirection: state.sortDirection,
      appliedFilters: Object.entries(
        this.normalizeFilters(state.appliedFilters)
      ).sort(([left], [right]) => left.localeCompare(right))
    });
  }

  private normalizeFilters(
    filters: Readonly<Record<string, string>>
  ): Record<string, string> {
    return Object.entries(filters).reduce<Record<string, string>>(
      (normalized, [key, value]) => {
        const normalizedValue = value.trim().toLowerCase();
        if (normalizedValue) {
          normalized[key] = normalizedValue;
        }
        return normalized;
      },
      {}
    );
  }
}
