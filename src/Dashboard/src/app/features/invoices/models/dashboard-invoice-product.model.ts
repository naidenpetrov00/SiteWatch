export interface DashboardInvoiceProduct {
  position: number;
  code: string | null;
  description: string | null;
  quantity: string | null;
  unit: string | null;
  unitPrice: string | null;
  discount: string | null;
  discountKind: 'percent' | 'amount' | null;
  amount: string | null;
}
