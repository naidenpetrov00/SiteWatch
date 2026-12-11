import { DOCUMENT } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import {
  QueryClient,
  injectMutation,
  injectQuery
} from '@tanstack/angular-query-experimental';
import { firstValueFrom } from 'rxjs';

import { buildApiUrl } from '../../../core/api/api-url';
import { OffersService } from '../../offers/services/offers.service';
import type { InitialProposalFields } from '../../offers/models/offer.models';
import {
  CreateProposalResponse,
  ProposalDetails,
  ProposalIssueFields,
  ProposalIssueReview,
  ProposalPdfAccess,
  ProposalRevisionReview,
  ProposalSummary,
  UpdateProposalMetadataRequest
} from '../models/proposal.models';

interface ProposalHistoryRoute {
  siteId: string;
  offerId: string;
}

interface ProposalDetailRoute {
  siteId: string;
  proposalId: string;
}

@Injectable({ providedIn: 'root' })
export class ProposalsService {
  private readonly http = inject(HttpClient);
  private readonly queryClient = inject(QueryClient);
  private readonly offersService = inject(OffersService);
  private readonly document = inject(DOCUMENT);
  private readonly historyRoute = signal<ProposalHistoryRoute>({
    siteId: '',
    offerId: ''
  });
  private readonly detailRoute = signal<ProposalDetailRoute>({
    siteId: '',
    proposalId: ''
  });

  readonly historyQuery = injectQuery<readonly ProposalSummary[]>(() => {
    const route = this.historyRoute();
    return {
      queryKey: this.historyKey(route.siteId, route.offerId),
      queryFn: () =>
        firstValueFrom(
          this.http.get<readonly ProposalSummary[]>(
            buildApiUrl(`/sites/${route.siteId}/offers/${route.offerId}/proposals`)
          )
        ),
      enabled: route.siteId.length > 0 && route.offerId.length > 0
    };
  });

  readonly detailQuery = injectQuery<ProposalDetails>(() => {
    const route = this.detailRoute();
    return {
      queryKey: this.detailKey(route.siteId, route.proposalId),
      queryFn: () =>
        firstValueFrom(
          this.http.get<ProposalDetails>(
            buildApiUrl(`/sites/${route.siteId}/proposals/${route.proposalId}`)
          )
        ),
      enabled: route.siteId.length > 0 && route.proposalId.length > 0
    };
  });

  readonly createMutation = injectMutation<
    CreateProposalResponse,
    Error,
    ProposalHistoryRoute & { recipientVersion: string; fields: InitialProposalFields }
  >(() => ({
    mutationKey: ['proposals', 'create'],
    mutationFn: ({ siteId, offerId, recipientVersion, fields }) =>
      firstValueFrom(
        this.http.post<CreateProposalResponse>(
          buildApiUrl(`/sites/${siteId}/offers/${offerId}/proposals`),
          { recipientVersion, fields }
        )
      ),
    onSettled: async (_, __, route) => this.refreshSite(route.siteId)
  }));

  readonly updateMetadataMutation = injectMutation<
    void,
    Error,
    UpdateProposalMetadataRequest
  >(() => ({
    mutationKey: ['proposals', 'update-metadata'],
    mutationFn: ({ siteId, proposalId, validUntil, publicNotes, paymentTerms, changeSummary }) =>
      firstValueFrom(
        this.http.put<void>(
          buildApiUrl(`/sites/${siteId}/proposals/${proposalId}`),
          { validUntil, publicNotes, paymentTerms, changeSummary }
        )
      ),
    onSettled: async (_, __, request) =>
      this.queryClient.invalidateQueries({
        queryKey: this.detailKey(request.siteId, request.proposalId)
      })
  }));

  readonly issueMutation = injectMutation<void, Error, ProposalDetailRoute & {
    reviewVersion: string;
    fields?: ProposalIssueFields;
    workingOfferId?: string | null;
  }>(
    () => ({
      mutationKey: ['proposals', 'issue'],
      mutationFn: ({ siteId, proposalId, reviewVersion, fields }) =>
        firstValueFrom(
          this.http.patch<void>(
            buildApiUrl(`/sites/${siteId}/proposals/${proposalId}/issue`),
            { reviewVersion, fields }
          )
        ),
      onSettled: async (_, __, route) =>
        this.refreshRevisionState(route.siteId, route.workingOfferId)
    })
  );

  configureHistory(siteId: string, offerId: string): void {
    this.historyRoute.set({ siteId, offerId });
  }

  configureDetail(siteId: string, proposalId: string): void {
    this.detailRoute.set({ siteId, proposalId });
  }

  create(siteId: string, offerId: string, recipientVersion: string, fields: InitialProposalFields): Promise<CreateProposalResponse> {
    return this.createMutation.mutateAsync({ siteId, offerId, recipientVersion, fields });
  }

  fetchHistory(siteId: string, offerId: string): Promise<readonly ProposalSummary[]> {
    return firstValueFrom(this.http.get<readonly ProposalSummary[]>(
      buildApiUrl(`/sites/${siteId}/offers/${offerId}/proposals`)
    ));
  }

  fetchProposal(siteId: string, proposalId: string): Promise<ProposalDetails> {
    return firstValueFrom(this.http.get<ProposalDetails>(
      buildApiUrl(`/sites/${siteId}/proposals/${proposalId}`)
    ));
  }

  updateMetadata(request: UpdateProposalMetadataRequest): Promise<void> {
    return this.updateMetadataMutation.mutateAsync(request);
  }

  issue(siteId: string, proposalId: string, reviewVersion: string, workingOfferId?: string | null,
    fields?: ProposalIssueFields): Promise<void> {
    return this.issueMutation.mutateAsync({ siteId, proposalId, reviewVersion, workingOfferId, fields });
  }

  reviewIssue(siteId: string, proposalId: string): Promise<ProposalIssueReview> {
    return firstValueFrom(this.http.get<ProposalIssueReview>(
      this.proposalUrl(siteId, proposalId, 'issue-review')
    ));
  }

  async startRevision(siteId: string, proposalId: string, changeRequestId?: string): Promise<CreateProposalResponse> {
    try {
      return await firstValueFrom(this.http.post<CreateProposalResponse>(
        this.proposalUrl(siteId, proposalId, 'revisions'), { changeRequestId }
      ));
    } finally {
      await this.refreshSite(siteId);
    }
  }

  reviewRevision(siteId: string, proposalId: string): Promise<ProposalRevisionReview> {
    return firstValueFrom(this.http.get<ProposalRevisionReview>(
      this.proposalUrl(siteId, proposalId, 'revision-review')
    ));
  }

  async linkChangeRequest(siteId: string, proposalId: string, changeRequestId: string): Promise<void> {
    try {
      await firstValueFrom(this.http.put<void>(
        this.proposalUrl(siteId, proposalId, 'change-request'), { changeRequestId }
      ));
    } finally {
      await this.refreshSite(siteId);
    }
  }

  async discardRevision(siteId: string, proposalId: string, workingOfferId: string | null): Promise<void> {
    try {
      await firstValueFrom(this.http.patch<void>(this.proposalUrl(siteId, proposalId, 'discard'), null));
    } finally {
      await this.refreshRevisionState(siteId, workingOfferId);
    }
  }

  async clarifyChanges(siteId: string, proposalId: string, requestId: string, comment: string): Promise<void> {
    try {
      await firstValueFrom(this.http.patch<void>(
        this.proposalUrl(siteId, proposalId, `change-requests/${requestId}/clarification`), { comment }
      ));
    } finally {
      await this.refreshSite(siteId);
    }
  }

  refreshDetail(siteId: string, proposalId: string): Promise<void> {
    return this.queryClient.invalidateQueries({ queryKey: this.detailKey(siteId, proposalId) });
  }

  async refreshSite(siteId: string): Promise<void> {
    await Promise.all([
      this.queryClient.invalidateQueries({ queryKey: ['proposals', 'site', siteId] }),
      this.offersService.refreshOfferList(siteId)
    ]);
  }

  private async refreshRevisionState(siteId: string, workingOfferId?: string | null): Promise<void> {
    if (workingOfferId) {
      await this.offersService.refreshRevisionCopy(siteId, workingOfferId);
    }
    await this.refreshSite(siteId);
  }

  private proposalUrl(siteId: string, proposalId: string, action: string): string {
    return buildApiUrl(`/sites/${siteId}/proposals/${proposalId}/${action}`);
  }

  async downloadPdf(siteId: string, proposalId: string): Promise<void> {
    const access = await firstValueFrom(
      this.http.get<ProposalPdfAccess>(
        buildApiUrl(`/sites/${siteId}/proposals/${proposalId}/pdf-access`)
      )
    );
    const anchor = this.document.createElement('a');
    anchor.href = buildApiUrl(access.url);
    anchor.download = access.fileName;
    anchor.rel = 'noopener';
    this.document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
  }

  private historyKey(siteId: string, offerId: string) {
    return ['proposals', 'site', siteId, 'offer', offerId, 'history'] as const;
  }

  private detailKey(siteId: string, proposalId: string) {
    return ['proposals', 'site', siteId, 'detail', proposalId] as const;
  }
}
