import { FormBuilder, ValidatorFn, Validators } from '@angular/forms';

import { ApproveInvoiceDraftRequest, InvoiceDraftAmounts, InvoiceDraftDetails, InvoiceDraftLine } from '../models/invoice-draft.model';
import { invoiceDateInputValue, toInvoiceDocumentDate, toInvoiceDocumentPaymentTime } from './invoice-document-dates';

export function createInvoiceReviewForm(builder: FormBuilder) {
  const form = builder.nonNullable;
  return form.group({
    supplierId: ['', Validators.required],
    supplier: form.group({
      name: ['', [Validators.required, Validators.maxLength(250)]],
      address: ['', [Validators.required, Validators.maxLength(500)]],
      eik: ['', [Validators.required, Validators.maxLength(13)]],
      vatNumber: ['', Validators.maxLength(32)]
    }),
    recipient: form.group({
      name: ['', Validators.maxLength(250)],
      address: ['', Validators.maxLength(500)],
      eik: ['', Validators.maxLength(13)],
      vatNumber: ['', Validators.maxLength(32)]
    }),
    invoiceNumber: ['', [Validators.required, Validators.maxLength(100)]],
    date: ['', Validators.required],
    taxEventDate: [''],
    paymentTerm: ['', Validators.required],
    paymentDate: [''],
    paymentTime: [''],
    currency: ['', Validators.pattern(/^[A-Za-z]{3}$/)],
    ...createInvoiceAmountControls(builder),
    paymentMethod: ['', [Validators.required, Validators.maxLength(100)]],
    iban: ['', Validators.maxLength(34)],
    confirmAmountMismatch: [false],
    lines: builder.array<ReturnType<typeof createInvoiceReviewLine>>([])
  });
}

export function createInvoiceAmountControls(builder: FormBuilder, amounts?: InvoiceDraftAmounts<string>) {
  const form = builder.nonNullable;
  return {
    totalValueExcludingVat: form.control(amounts?.totalValueExcludingVat ?? '', [Validators.required, validAmount(0n, MAX_AMOUNT)]),
    vatRate: form.control(amounts?.vatRate ?? '', validAmount(0n, 10_000n)),
    vat: form.control(amounts?.vat ?? '', [Validators.required, validAmount(0n, MAX_AMOUNT)]),
    totalValueIncludingVat: form.control(amounts?.totalValueIncludingVat ?? '', [Validators.required, validAmount(1n, MAX_AMOUNT)])
  };
}

export function createInvoiceReviewLine(builder: FormBuilder, line?: InvoiceDraftLine) {
  return builder.group({
    code: [line?.code ?? '', Validators.maxLength(100)],
    description: [line?.description ?? '', Validators.maxLength(1000)],
    quantity: builder.control(line?.quantity ?? null, decimalScale(4)),
    unit: [line?.unit ?? '', Validators.maxLength(50)],
    unitPrice: builder.control(line?.unitPrice ?? null, decimalScale(4)),
    discount: builder.control(line?.discount ?? null, decimalScale(4)),
    discountKind: builder.control<'' | 'amount' | 'percent'>(line?.discountKind ?? '', { nonNullable: true }),
    amount: builder.control(line?.amount ?? null, decimalScale(2))
  });
}

export type InvoiceReviewForm = ReturnType<typeof createInvoiceReviewForm>;

export function fillPristineInvoiceReviewSupplier(form: InvoiceReviewForm, draft: InvoiceDraftDetails): void {
  const supplier = form.controls.supplier;
  const extracted = partyToForm(draft.supplier);

  for (const field of ['name', 'address', 'eik', 'vatNumber'] as const) {
    const control = supplier.controls[field];
    if (control.pristine) control.setValue(extracted[field], { emitEvent: false });
  }
  form.updateValueAndValidity();
}

export function fillInvoiceReviewForm(form: InvoiceReviewForm, builder: FormBuilder, draft: InvoiceDraftDetails): void {
  form.patchValue({
    supplier: partyToForm(draft.supplier),
    recipient: partyToForm(draft.recipient),
    invoiceNumber: draft.invoiceNumber ?? '',
    date: invoiceDateInputValue(draft.date),
    taxEventDate: invoiceDateInputValue(draft.taxEventDate),
    paymentTerm: invoiceDateInputValue(draft.paymentTerm),
    currency: draft.currency ?? '',
    totalValueExcludingVat: draft.amounts?.totalValueExcludingVat ?? String(draft.totalValueExcludingVat ?? ''),
    vatRate: draft.amounts?.vatRate ?? String(draft.vatRate ?? ''),
    vat: draft.amounts?.vat ?? String(draft.vat ?? ''),
    totalValueIncludingVat: draft.amounts?.totalValueIncludingVat ?? String(draft.totalValueIncludingVat ?? ''),
    paymentMethod: draft.paymentMethod ?? '',
    iban: draft.iban ?? ''
  }, { emitEvent: false });
  form.setControl('lines', builder.array(draft.lines.map((line) => createInvoiceReviewLine(builder, line))),
    { emitEvent: false });
  form.updateValueAndValidity();
}

export function toInvoiceApprovalRequest(form: InvoiceReviewForm): ApproveInvoiceDraftRequest {
  const value = form.getRawValue();
  return {
    supplierId: value.supplierId,
    supplier: value.supplier,
    recipient: value.recipient,
    invoiceNumber: value.invoiceNumber,
    date: toInvoiceDocumentDate(value.date),
    taxEventDate: toInvoiceDocumentDate(value.taxEventDate),
    paymentTerm: toInvoiceDocumentDate(value.paymentTerm),
    currency: value.currency,
    ...normalizeInvoiceAmounts(value),
    paymentMethod: value.paymentMethod,
    iban: value.iban,
    paymentDate: toInvoiceDocumentDate(value.paymentDate),
    paymentTime: toInvoiceDocumentPaymentTime(value.paymentDate, value.paymentTime),
    confirmAmountMismatch: value.confirmAmountMismatch,
    lines: value.lines.map((line) => ({
      ...line,
      discountKind: line.discountKind || null
    }))
  };
}

export function normalizeInvoiceAmounts(amounts: InvoiceDraftAmounts<string>): InvoiceDraftAmounts<string> {
  return {
    totalValueExcludingVat: normalizeAmount(amounts.totalValueExcludingVat),
    vatRate: normalizeAmount(amounts.vatRate),
    vat: normalizeAmount(amounts.vat),
    totalValueIncludingVat: normalizeAmount(amounts.totalValueIncludingVat)
  };
}

export function invoiceAmountsEqual(first: InvoiceDraftAmounts<string>, second: InvoiceDraftAmounts<string>): boolean {
  return toHundredths(first.totalValueExcludingVat) === toHundredths(second.totalValueExcludingVat)
    && toHundredths(first.vatRate) === toHundredths(second.vatRate)
    && toHundredths(first.vat) === toHundredths(second.vat)
    && toHundredths(first.totalValueIncludingVat) === toHundredths(second.totalValueIncludingVat);
}

export function invoiceReviewAmountDifferences(
  net: string | null, vat: string | null, total: string | null, rate: string | null
) {
  const netCents = toHundredths(net);
  const vatCents = toHundredths(vat);
  const totalCents = toHundredths(total);
  const rateHundredths = toHundredths(rate);
  if (netCents === null || vatCents === null || totalCents === null) {
    return { vat: false, total: false };
  }

  return {
    vat: rateHundredths !== null && (netCents * rateHundredths + 5000n) / 10000n !== vatCents,
    total: netCents + vatCents !== totalCents
  };
}

const MAX_AMOUNT = 999_999_999_999_999_999n;

function normalizeAmount(value: string | null): string | null {
  return value?.trim().replace(',', '.') || null;
}

function toHundredths(value: string | null): bigint | null {
  const normalized = normalizeAmount(value);
  if (!normalized || !/^\d{1,16}(?:\.\d{1,2})?$/.test(normalized)) return null;

  const [whole, fraction = ''] = normalized.split('.');
  return BigInt(whole + fraction.padEnd(2, '0'));
}

function validAmount(minimum: bigint, maximum: bigint): ValidatorFn {
  return (control) => {
    const value = control.value as string;
    if (value === '') return null;

    const hundredths = toHundredths(value);
    return hundredths !== null && hundredths >= minimum && hundredths <= maximum ? null : { invalidAmount: true };
  };
}

function partyToForm(party: InvoiceDraftDetails['supplier']) {
  return {
    name: party.name ?? '',
    address: party.address ?? '',
    eik: party.eik ?? '',
    vatNumber: party.vatNumber ?? ''
  };
}

function decimalScale(scale: number): ValidatorFn {
  return (control) => {
    const value = control.value as number | null;
    if (value === null) return null;

    const text = String(value);
    const [, fraction = ''] = text.split('.');
    return Number.isFinite(value) && Math.abs(value) < 10 ** (18 - scale)
      && !/[eE]/.test(text) && fraction.length <= scale ? null : { decimalScale: scale };
  };
}
