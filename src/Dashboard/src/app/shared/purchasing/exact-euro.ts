export function parseEuroInput(value: string): string | null | undefined {
  const normalized = value.trim().replace(',', '.').replace(/^\./, '0.');
  if (normalized === '') {
    return null;
  }

  if (!/^\d+(?:\.\d{1,2})?$/.test(normalized)) {
    return undefined;
  }

  const [whole, fraction = ''] = normalized.split('.');
  const significantWhole = whole.replace(/^0+(?=\d)/, '');
  return significantWhole.length <= 16 ? `${significantWhole}.${fraction.padEnd(2, '0')}` : undefined;
}

export function formatExactEuro(amount: string | null | undefined): string {
  if (amount == null) {
    return '';
  }

  const [whole, fraction = ''] = amount.split('.');
  return `${whole}.${fraction.padEnd(2, '0')} EUR`;
}
