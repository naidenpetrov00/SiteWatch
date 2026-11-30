const dateOnly = new Intl.DateTimeFormat(undefined, {
  dateStyle: "medium",
  timeZone: "UTC",
});

const dateTime = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });

export const formatPolicyDate = (value: string) =>
  dateOnly.format(new Date(`${value}T00:00:00Z`));

export const formatRequestDate = (value: string) => dateTime.format(new Date(value));

export function parseInsuranceRouteId(value: unknown) {
  if (typeof value !== "string" || value.length !== 36) return undefined;
  return /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(value)
    ? value.toLowerCase()
    : undefined;
}
