const euros = new Intl.NumberFormat("el-GR", {
  style: "currency",
  currency: "EUR",
});
const dates = new Intl.DateTimeFormat("el-GR", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  timeZone: "UTC",
});

export function formatEuros(amount: number): string {
  return euros.format(amount);
}

const compactEuros = new Intl.NumberFormat("el-GR", {
  style: "currency",
  currency: "EUR",
  notation: "compact",
  maximumFractionDigits: 1,
});

/**
 * A headline amount, read at a glance: 17,3 εκ. € rather than
 * 17.332.172,21 €. Below 10.000 € it is shown in full.
 */
export function formatEurosShort(amount: number): string {
  return Math.abs(amount) < 10_000
    ? euros.format(amount)
    : compactEuros.format(amount);
}

/** Formats a YYYY-MM-DD date the Greek way, 31/12/2025. */
export function formatDate(date: string): string {
  const value = new Date(`${date.slice(0, 10)}T00:00:00Z`);
  return Number.isNaN(value.getTime()) ? date : dates.format(value);
}

const dateTimes = new Intl.DateTimeFormat("el-GR", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
  timeZone: "Europe/Athens",
});

/** Formats an ISO timestamp in Athens time, 04/11/2026, 15:05. */
export function formatDateTime(iso: string): string {
  const value = new Date(iso);
  return Number.isNaN(value.getTime()) ? iso : dateTimes.format(value);
}

/** A count and its noun, as in "1 πληρωμή" and "1.204 πληρωμές". */
export function plural(count: number, one: string, many: string): string {
  return `${count.toLocaleString("el-GR")} ${count === 1 ? one : many}`;
}

/** GEMI's statuses are Greek: Ενεργή is active, anything else is not. */
export function isActive(status: string): boolean {
  const folded = status.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  return folded.startsWith("ενεργ");
}
