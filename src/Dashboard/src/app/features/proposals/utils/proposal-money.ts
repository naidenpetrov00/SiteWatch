export function formatProposalMoney(value: number | string | null | undefined): string {
  if (value == null) return 'Unavailable';
  if (typeof value === 'string') return `${value} EUR`;
  return new Intl.NumberFormat(undefined, {
    style: 'currency',
    currency: 'EUR'
  }).format(value);
}
