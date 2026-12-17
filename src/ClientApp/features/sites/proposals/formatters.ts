const PLACEHOLDER = "—";

const quantityFormatter = new Intl.NumberFormat(undefined, { maximumFractionDigits: 8 });

export const formatProposalQuantity = (value: number) => quantityFormatter.format(value);

export const formatProposalMoney = (value: number | string, currencyCode: string | null | undefined) => {
  if (typeof value === "string") return `${value} ${currencyCode ?? "EUR"}`;
  if (typeof currencyCode !== "string" || !currencyCode.trim()) {
    return `${formatProposalQuantity(value)} (currency unavailable)`;
  }

  try {
    return new Intl.NumberFormat(undefined, { style: "currency", currency: currencyCode }).format(value);
  } catch {
    return `${formatProposalQuantity(value)} (${currencyCode})`;
  }
};

const unitSymbols: Readonly<Record<string, string>> = { m2: "m²", m3: "m³" };
const pluralUnits: Readonly<Record<string, string>> = {
  piece: "pieces",
  pack: "packs",
  box: "boxes",
  set: "sets",
  roll: "rolls",
  bag: "bags",
};

export const formatProposalMeasurement = (quantity: string, unit: string) => {
  const label = unitSymbols[unit] ?? (quantity === "1" ? unit : pluralUnits[unit] ?? unit);
  return `${quantity} ${label}`;
};

const dateFormatter = new Intl.DateTimeFormat(undefined, {
  dateStyle: "medium",
  timeZone: "UTC",
});

const dateTimeFormatter = new Intl.DateTimeFormat(undefined, {
  dateStyle: "medium",
  timeStyle: "short",
});

const parseTimestamp = (value: string | null | undefined) => {
  if (typeof value !== "string" || !value.trim()) return null;

  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
};

const parseDateOnly = (value: string | null | undefined) => {
  if (typeof value !== "string" || !value.trim()) return null;

  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;

  const [, year, month, day] = match;
  const parsed = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
  return parsed.getUTCFullYear() === Number(year) &&
    parsed.getUTCMonth() === Number(month) - 1 &&
    parsed.getUTCDate() === Number(day)
    ? parsed
    : null;
};

export const formatProposalTimestamp = (value: string | null | undefined) => {
  const parsed = parseTimestamp(value);
  return parsed ? dateTimeFormatter.format(parsed) : PLACEHOLDER;
};

export const formatProposalDateOnly = (value: string | null | undefined) => {
  const parsed = parseDateOnly(value);
  return parsed ? dateFormatter.format(parsed) : PLACEHOLDER;
};
