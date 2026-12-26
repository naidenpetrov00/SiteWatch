import { HttpClient, HttpErrorResponse, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';

import { buildApiUrl } from '../../../core/api/api-url';

export interface InvoiceDraftSummary {
  id: string;
  numberId: number;
  created: string;
  sourceSite: { id: string; name: string } | null;
}

interface InvoiceDraftPage {
  items: InvoiceDraftSummary[];
  filteredCount: number;
  totalCount: number;
}

type InvoiceDocument = { pdf: File } | { photos: readonly File[] };

@Injectable({ providedIn: 'root' })
export class InvoiceDraftsService {
  private readonly http = inject(HttpClient);

  list(pageIndex: number, pageSize: number): Promise<InvoiceDraftPage> {
    const params = new HttpParams().set('pageIndex', pageIndex).set('pageSize', pageSize);
    return firstValueFrom(this.http.get<InvoiceDraftPage>(buildApiUrl('/invoices/drafts'), { params }));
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
