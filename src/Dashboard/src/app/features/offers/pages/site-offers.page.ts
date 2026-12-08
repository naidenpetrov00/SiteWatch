import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  signal
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { Router, RouterLink } from '@angular/router';

import { DataTableComponent } from '../../../shared/data-table/data-table.component';
import {
  DataTableColumn,
  DataTableState
} from '../../../shared/data-table/data-table.types';
import {
  OFFER_STATUS_OPTIONS,
  OfferSummary
} from '../models/offer.models';
import { OffersService } from '../services/offers.service';

const OFFER_COLUMNS: readonly DataTableColumn<OfferSummary>[] = [
  {
    key: 'numberId',
    label: 'Offer #',
    sortable: true,
    filter: { kind: 'number', placeholder: 'Filter offer number' }
  },
  {
    key: 'title',
    label: 'Offer',
    sortable: true,
    filter: { kind: 'text', placeholder: 'Filter title' },
    displayFormatter: (_, offer) => offer.title || 'Untitled offer'
  },
  {
    key: 'status',
    label: 'Status',
    sortable: true,
    displayFormatter: (_, offer) => {
      const current = offer.hasOpenChangeRequest ? 'Changes requested' :
        offer.currentProposalStatus === 'Draft' ? 'Proposal draft' : offer.currentProposalStatus ?? offer.status;
      if (offer.activeRevisionDraftId) return `${current} · Revision draft`;
      return offer.status === 'Archived' && current !== 'Archived' ? `${current} · Offer archived` : current;
    },
    filter: { kind: 'select', placeholder: 'Offer status', options: OFFER_STATUS_OPTIONS }
  },
  {
    key: 'exactAmount',
    label: 'Total',
    align: 'end',
    displayFormatter: (_, offer) => offer.exactAmount
      ? `${offer.isPartialAmount ? 'Partial total · ' : ''}${offer.exactAmount} ${offer.currencyCode ?? 'EUR'}`
      : 'Unavailable'
  },
  {
    key: 'id',
    label: 'Next action',
    align: 'end',
    cellType: 'button',
    displayFormatter: (_, offer) => actionLabel(offer),
    ariaLabelAccessor: offer => `${actionLabel(offer)} for offer ${offer.numberId}`
  }
];

function actionLabel(offer: OfferSummary): string {
  if (offer.activeRevisionDraftId) return 'Continue revision';
  if (offer.hasOpenChangeRequest) return 'Review request';
  if (offer.currentProposalStatus === 'Accepted') return 'Open Work Plan';
  if (offer.currentProposalStatus === 'Draft' || offer.status === 'Finalized' && !offer.currentProposalId) {
    return 'Review Proposal';
  }
  if (offer.currentProposalId) return 'View proposal';
  return offer.status === 'Draft' ? 'Continue editing' : 'View offer';
}

@Component({
  selector: 'app-site-offers-page',
  imports: [DataTableComponent, MatButtonModule, RouterLink],
  templateUrl: './site-offers.page.html',
  styleUrl: './site-offers.page.css',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class SiteOffersPage {
  private readonly offersService = inject(OffersService);
  private readonly router = inject(Router);

  readonly siteId = input.required<string>();
  readonly tableState = signal<DataTableState<OfferSummary> | null>(null);
  readonly columns = OFFER_COLUMNS;
  readonly pageSize = 50;
  readonly pageSizeOptions = [50, 100, 500, 1000] as const;
  readonly site = computed(() => this.offersService.siteQuery.data());
  readonly offers = computed(
    () => this.offersService.siteOffersQuery.data()?.items ?? []
  );
  readonly filteredCount = computed(
    () => this.offersService.siteOffersQuery.data()?.filteredCount ?? 0
  );
  readonly totalCount = computed(
    () => this.offersService.siteOffersQuery.data()?.totalCount ?? 0
  );

  constructor() {
    effect(() => this.offersService.configureList(this.siteId()));
    effect(() => {
      const state = this.tableState();
      if (state) {
        this.offersService.setTableState(state);
      }
    });
  }

  onTableStateChange(state: DataTableState<OfferSummary>): void {
    this.tableState.set(state);
  }

  async openOffer(offer: OfferSummary): Promise<void> {
    const site = ['/sites', this.siteId()];
    if (offer.activeRevisionOfferId) {
      await this.router.navigate([...site, 'offers', offer.activeRevisionOfferId]);
      return;
    }
    const id = offer.activeRevisionDraftId ?? offer.currentProposalId;
    if (id) {
      const area = offer.currentProposalStatus === 'Accepted' ? 'work-plans' : 'proposals';
      await this.router.navigate([...site, area, id],
        { queryParams: actionLabel(offer) === 'Review Proposal' ? { review: '1' } : {} });
      return;
    }
    await this.router.navigate([...site, 'offers', offer.id],
      { queryParams: actionLabel(offer) === 'Review Proposal' ? { review: '1' } : {} });
  }

  isLoading(): boolean {
    return (
      this.offersService.siteQuery.isPending() ||
      this.offersService.siteOffersQuery.isPending()
    );
  }

  hasLoadError(): boolean {
    return (
      this.offersService.siteQuery.isError() ||
      this.offersService.siteOffersQuery.isError()
    );
  }
}
