export function invoiceDateInputValue(value: string | null): string {
  return value?.slice(0, 10) ?? '';
}

export function toInvoiceLocalCalendarDate(value: string | null): Date | null {
  const day = invoiceDateInputValue(value);
  if (!day) return null;

  const date = new Date(`${day}T00:00:00`);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function toInvoiceDocumentDate(value: string | null | undefined, storedDate?: string | null): string | null {
  if (storedDate && value === invoiceDateInputValue(storedDate)) return storedDate;

  return value ? `${value}T00:00:00Z` : null;
}

export function invoicePaymentClockTime(value: string | null): string {
  // Payment time is the clock value printed on the document.
  return value?.match(/T(\d{2}:\d{2})/)?.[1] ?? '';
}

export function toInvoiceDocumentPaymentTime(date: string | null | undefined, time: string): string | null {
  return date && time ? `${date}T${time}:00Z` : null;
}
