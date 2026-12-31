import { InvoiceSiteAllocationRequest } from './invoice-site-allocation.model';
import { InvoiceDraftAmounts } from './invoice-draft.model';

export interface CreateDashboardInvoiceRequest {
  supplierId: string;
  invoiceNumber: string;
  date: string;
  paymentTerm: string | null;
  totalValue: number;
  vatRate: number;
  paymentMethod: string;
  paymentDate?: string;
  paymentTime?: string;
  siteAllocations: readonly InvoiceSiteAllocationRequest[];
}

export interface UpdateDashboardInvoiceRequest extends CreateDashboardInvoiceRequest {
  invoiceId: string;
  reviewedAmounts?: InvoiceDraftAmounts<string> & { confirmAmountMismatch: boolean };
}
