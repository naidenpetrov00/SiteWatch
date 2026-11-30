import { HttpErrorResponse } from '@angular/common/http';

export function isInsuranceConflict(error: unknown): boolean {
  return error instanceof HttpErrorResponse && error.status === 409;
}

export function insuranceError(error: unknown, fallback: string): string {
  if (!(error instanceof HttpErrorResponse)) return fallback;
  if (error.status === 403) return 'You do not have permission for this insurance operation.';
  if (error.status === 404) return 'This insurance record is unavailable for the selected site.';
  if (error.status === 413) return 'The PDF must be 100 MiB or smaller.';

  const body: unknown = error.error;
  if (body && typeof body === 'object') {
    if ('detail' in body && typeof body.detail === 'string') return body.detail;
    if ('details' in body && Array.isArray(body.details)) {
      const messages = body.details.flatMap((item: unknown) =>
        item && typeof item === 'object' && 'message' in item && typeof item.message === 'string'
          ? [item.message]
          : []
      );
      if (messages.length) return messages.join(' ');
    }
    if ('title' in body && typeof body.title === 'string') return body.title;
  }

  return fallback;
}

export function validateInsurancePdf(file: File): string {
  if (file.size > 100 * 1024 * 1024) return 'The PDF must be 100 MiB or smaller.';
  if (!file.size || (file.type && file.type.toLowerCase() !== 'application/pdf')) {
    return 'Select a non-empty PDF file.';
  }
  if (!file.type && !/\.pdf$/i.test(file.name)) return 'Select a PDF file.';
  return '';
}
