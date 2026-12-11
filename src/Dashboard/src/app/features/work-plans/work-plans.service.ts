import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { QueryClient } from '@tanstack/angular-query-experimental';
import { firstValueFrom } from 'rxjs';

import { buildApiUrl } from '../../core/api/api-url';
import {
  AdminSupplement, SupplementDraftRequest, SupplementReview,
  PurchasePreview,
  PurchasePreviewRequest,
  PurchaseStatus,
  WorkPlanDetails,
  WorkPlanSummary,
  WorkProgressUpdate
} from './work-plan.models';

@Injectable({ providedIn: 'root' })
export class WorkPlansService {
  private readonly http = inject(HttpClient);
  private readonly queryClient = inject(QueryClient);

  list(siteId: string | null): Promise<readonly WorkPlanSummary[]> {
    const path = siteId ? `/sites/${siteId}/work-plans` : '/my-work-plans';
    return firstValueFrom(this.http.get<readonly WorkPlanSummary[]>(buildApiUrl(path)));
  }

  async get(siteId: string, proposalId: string, canOpen: boolean): Promise<WorkPlanDetails> {
    const url = this.url(siteId, proposalId);
    try {
      return await firstValueFrom(this.http.get<WorkPlanDetails>(url));
    } catch (error) {
      if (!(error instanceof HttpErrorResponse) || error.status !== 404 || !canOpen) {
        throw error;
      }

      await firstValueFrom(this.http.put<void>(url, {}));
      return firstValueFrom(this.http.get<WorkPlanDetails>(url));
    }
  }

  async reloadAdminPlan(siteId: string, proposalId: string): Promise<WorkPlanDetails> {
    const plan = await this.get(siteId, proposalId, false);
    this.queryClient.setQueriesData<WorkPlanDetails>({
      queryKey: ['work-plans', 'detail', siteId, proposalId],
      predicate: query => query.queryKey[5] === true
    }, plan);
    return plan;
  }

  assign(siteId: string, proposalId: string, version: string, assigneeId: string): Promise<void> {
    return firstValueFrom(this.http.put<void>(`${this.url(siteId, proposalId)}/assignee`, { version, assigneeId }));
  }

  start(siteId: string, proposalId: string, version: string): Promise<void> {
    return firstValueFrom(this.http.patch<void>(`${this.url(siteId, proposalId)}/start`, { version }));
  }

  progress(siteId: string, proposalId: string, rowId: string, update: WorkProgressUpdate): Promise<void> {
    return firstValueFrom(this.http.put<void>(`${this.url(siteId, proposalId)}/progress/${rowId}`, update));
  }

  preview(siteId: string, proposalId: string, request: PurchasePreviewRequest): Promise<PurchasePreview> {
    return firstValueFrom(this.http.post<PurchasePreview>(`${this.url(siteId, proposalId)}/purchasing/preview`, request));
  }

  confirm(siteId: string, proposalId: string, review: PurchasePreviewRequest, previewToken: string): Promise<void> {
    return firstValueFrom(this.http.put<void>(`${this.url(siteId, proposalId)}/purchasing/confirmation`, { review, previewToken }));
  }

  advance(siteId: string, proposalId: string, version: string, allocationId: string, status: PurchaseStatus): Promise<void> {
    return firstValueFrom(this.http.patch<void>(`${this.url(siteId, proposalId)}/purchasing/allocations/${allocationId}/status`, { version, status }));
  }

  supplements(siteId: string, proposalId: string): Promise<readonly AdminSupplement[]> {
    return firstValueFrom(this.http.get<readonly AdminSupplement[]>(`${this.url(siteId, proposalId)}/supplements`));
  }

  saveSupplement(siteId: string, proposalId: string, id: string | null, draft: SupplementDraftRequest): Promise<AdminSupplement> {
    const url = `${this.url(siteId, proposalId)}/supplements`;
    return firstValueFrom(id ? this.http.put<AdminSupplement>(`${url}/${id}`, draft)
      : this.http.post<AdminSupplement>(url, draft));
  }

  deleteSupplement(siteId: string, proposalId: string, id: string, version: string): Promise<void> {
    return firstValueFrom(this.http.delete<void>(`${this.url(siteId, proposalId)}/supplements/${id}`, { params: { version } }));
  }

  reviewSupplement(siteId: string, proposalId: string, id: string): Promise<SupplementReview> {
    return firstValueFrom(this.http.get<SupplementReview>(`${this.url(siteId, proposalId)}/supplements/${id}/review`));
  }

  sendSupplement(siteId: string, proposalId: string, id: string, reviewToken: string): Promise<AdminSupplement> {
    return firstValueFrom(this.http.patch<AdminSupplement>(
      `${this.url(siteId, proposalId)}/supplements/${id}/send`, { reviewToken }));
  }

  withdrawSupplement(siteId: string, proposalId: string, id: string): Promise<AdminSupplement> {
    return firstValueFrom(this.http.patch<AdminSupplement>(`${this.url(siteId, proposalId)}/supplements/${id}/withdraw`, null));
  }

  refresh(): Promise<void> {
    return this.queryClient.invalidateQueries({ queryKey: ['work-plans'] });
  }

  private url(siteId: string, proposalId: string): string {
    return buildApiUrl(`/sites/${siteId}/work-plans/${proposalId}`);
  }
}
