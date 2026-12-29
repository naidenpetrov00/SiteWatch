import { HttpClient, HttpErrorResponse, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { QueryClient } from '@tanstack/angular-query-experimental';

import { buildApiUrl } from '../../../core/api/api-url';
import { ApproveInvoiceDraftRequest, InvoiceDraftDetails, InvoiceDraftSummary } from '../models/invoice-draft.model';

export type { InvoiceDraftSummary } from '../models/invoice-draft.model';

interface InvoiceDraftPage {
  items: InvoiceDraftSummary[];
  filteredCount: number;
  totalCount: number;
}

type InvoiceDocument = { pdf: File } | { photos: readonly File[] };

@Injectable({ providedIn: 'root' })
export class InvoiceDraftsService {
  private readonly http = inject(HttpClient);
  private readonly queryClient = inject(QueryClient);

  list(pageIndex: number, pageSize: number): Promise<InvoiceDraftPage> {
    const params = new HttpParams().set('pageIndex', pageIndex).set('pageSize', pageSize);
    return firstValueFrom(this.http.get<InvoiceDraftPage>(buildApiUrl('/invoices/drafts'), { params }));
  }

  get(invoiceId: string): Promise<InvoiceDraftDetails> {
    return firstValueFrom(this.http.get<InvoiceDraftDetails>(buildApiUrl(`/invoices/drafts/${encodeURIComponent(invoiceId)}`)));
  }

  loadPdf(invoiceId: string) {
    return this.http.get(buildApiUrl(`/invoices/drafts/${encodeURIComponent(invoiceId)}/file`), { responseType: 'arraybuffer' });
  }

  approve(invoiceId: string, request: ApproveInvoiceDraftRequest): Promise<{ id: string }> {
    return firstValueFrom(this.http.patch<{ id: string }>(
      buildApiUrl(`/invoices/drafts/${encodeURIComponent(invoiceId)}/approve`), request
    ));
  }

  async refreshLists(): Promise<void> {
    await Promise.all([
      this.queryClient.invalidateQueries({ queryKey: ['invoices', 'drafts'] }),
      this.queryClient.invalidateQueries({ queryKey: ['invoices', 'dashboard'] })
    ]);
  }

  submit(document: InvoiceDocument, key: string): Promise<{ id: string }> {
    const form = new FormData();
    let path = '/invoices/drafts';
    if ('pdf' in document) {
      form.append('file', document.pdf);
    } else {
      path += '/photos';
      for (const photo of document.photos) {
        form.append('photos', photo);
      }
    }

    return firstValueFrom(this.http.post<{ id: string }>(buildApiUrl(path), form, {
      headers: { 'Idempotency-Key': key }
    }));
  }

  preview(file: File): Promise<Blob> {
    const form = new FormData();
    form.append('file', file);
    return firstValueFrom(this.http.post(buildApiUrl('/invoices/drafts/photos/preview'), form, {
      responseType: 'blob'
    }));
  }
}

export function invoiceDraftUploadError(error: unknown): string {
  if (error instanceof HttpErrorResponse) {
    if (error.status === 0) {
      return 'The upload could not be confirmed. Check your connection and retry.';
    }

    if (error.status === 413) {
      return 'The upload exceeds the 20 MB limit.';
    }

    const payload = error.error as { details?: { message?: string }[]; detail?: string } | null;
    const validationMessage = Array.isArray(payload?.details)
      ? payload.details.find((detail) => typeof detail?.message === 'string')?.message
      : undefined;
    const problemDetail = typeof payload?.detail === 'string' ? payload.detail : undefined;
    const message = validationMessage || problemDetail;
    if (message) {
      return message;
    }
  }

  return 'The invoice could not be submitted. Retry to confirm your upload.';
}
