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

/** Formats a YYYY-MM-DD date the Greek way, 31/12/2025. */
export function formatDate(date: string): string {
  const value = new Date(`${date.slice(0, 10)}T00:00:00Z`);
  return Number.isNaN(value.getTime()) ? date : dates.format(value);
}
