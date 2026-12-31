import { InvoiceDraftAmounts } from './invoice-draft.model';
import { DashboardInvoiceSiteAllocation } from './invoice-site-allocation.model';

export interface DashboardInvoice {
  id: string;
  numberId: number;
  isComplete: boolean;
  hasReviewedDocument?: boolean;
  supplierId: string | null;
  supplierDisplayLabel: string | null;
  registeredSupplierDisplayLabel?: string | null;
  supplierVatNumber?: string | null;
  iban?: string | null;
  submittedFromSiteName: string | null;
  invoiceNumber: string | null;
  date: string | null;
  created: string;
  taxIdentifier: string | null;
  address: string | null;
  email: string | null;
  phoneNumber: string | null;
  contactPerson: string | null;
  paymentTerm: string | null;
  totalValueExcludingVat: number | null;
  vatRate: number | null;
  vat: number | null;
  reviewedAmounts?: InvoiceDraftAmounts<string> | null;
  totalValueIncludingVat: number | null;
  paymentDate: string | null;
  paymentTime: string | null;
  paymentMethod: string | null;
  siteAllocations: readonly DashboardInvoiceSiteAllocation[];
}
