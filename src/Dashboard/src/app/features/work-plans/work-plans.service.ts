import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { QueryClient } from '@tanstack/angular-query-experimental';
import { firstValueFrom } from 'rxjs';

import { buildApiUrl } from '../../core/api/api-url';
import {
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

  advance(siteId: string, proposalId: string, version: string, materialId: string, status: PurchaseStatus): Promise<void> {
    return firstValueFrom(this.http.patch<void>(`${this.url(siteId, proposalId)}/purchasing/rows/${materialId}/status`, { version, status }));
  }

  refresh(): Promise<void> {
    return this.queryClient.invalidateQueries({ queryKey: ['work-plans'] });
  }

  private url(siteId: string, proposalId: string): string {
    return buildApiUrl(`/sites/${siteId}/work-plans/${proposalId}`);
  }
}
