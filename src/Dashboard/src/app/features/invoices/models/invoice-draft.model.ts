export type InvoiceExtractionStatus = 'notRequested' | 'pending' | 'processing' | 'succeeded' | 'failed';

interface InvoiceDraftSourceSite {
  id: string;
  name: string;
}

export interface InvoiceDraftSummary {
  id: string;
  numberId: number;
  created: string;
  extractionStatus: InvoiceExtractionStatus;
  sourceSite: InvoiceDraftSourceSite | null;
}

export interface InvoiceDraftParty {
  name: string | null;
  address: string | null;
  eik: string | null;
  vatNumber: string | null;
}

export interface InvoiceDraftLine {
  code: string | null;
  description: string | null;
  quantity: number | null;
  unit: string | null;
  unitPrice: number | null;
  discount: number | null;
  discountKind: 'percent' | 'amount' | null;
  amount: number | null;
}

interface InvoiceDraftValues {
  supplier: InvoiceDraftParty;
  recipient: InvoiceDraftParty;
  invoiceNumber: string | null;
  date: string | null;
  taxEventDate: string | null;
  paymentTerm: string | null;
  currency: string | null;
  paymentMethod: string | null;
  iban: string | null;
}

export interface InvoiceDraftAmounts<T> {
  totalValueExcludingVat: T | null;
  vatRate: T | null;
  vat: T | null;
  totalValueIncludingVat: T | null;
}

export interface InvoiceDraftDetails extends InvoiceDraftSummary, InvoiceDraftValues, InvoiceDraftAmounts<number> {
  fileName: string;
  fileUrl: string;
  amounts?: InvoiceDraftAmounts<string>;
  lines: readonly (InvoiceDraftLine & { position: number })[];
}

export interface ApproveInvoiceDraftRequest extends InvoiceDraftValues, InvoiceDraftAmounts<string> {
  supplierId: string;
  paymentDate: string | null;
  paymentTime: string | null;
  lines: readonly InvoiceDraftLine[];
  confirmAmountMismatch: boolean;
}

export const INVOICE_EXTRACTION_STATUS: Record<
  InvoiceExtractionStatus, { label: string; tone: 'neutral' | 'info' | 'success' | 'warning' }
> = {
  notRequested: { label: 'Manual entry', tone: 'neutral' },
  pending: { label: 'Waiting for extraction', tone: 'neutral' },
  processing: { label: 'Extracting', tone: 'info' },
  succeeded: { label: 'Ready to review', tone: 'success' },
  failed: { label: 'Extraction failed', tone: 'warning' }
};

export function isExtractionActive(status: InvoiceExtractionStatus | undefined): boolean {
  return status === 'pending' || status === 'processing';
}
