// Periods as the registers are asked about them: whole calendar quarters,
// trimmed to the period afterwards, so the cache can answer them again.

import type { OverviewPeriod } from "../shared/overview";

/**
 * The calendar quarters covering a period, newest first. Registers are asked
 * for whole quarters and the answers trimmed to the period here, so the same
 * requests repeat from day to day and across periods, and the response cache
 * keeps answering them. A quarter fits within Diavgeia's 181-day limit.
 */
export function quarters(
  from: string,
  to: string,
): { from: string; to: string }[] {
  const result: { from: string; to: string }[] = [];
  let year = Number(from.slice(0, 4));
  let quarter = Math.floor((Number(from.slice(5, 7)) - 1) / 3);
  for (;;) {
    const start = `${year}-${String(quarter * 3 + 1).padStart(2, "0")}-01`;
    if (start > to) break;
    const end = new Date(Date.UTC(year, quarter * 3 + 3, 0));
    result.push({ from: start, to: isoDate(end) });
    quarter = (quarter + 1) % 4;
    if (quarter === 0) year++;
  }
  return result.reverse();
}

/** Runs `load` for each quarter of the period, `parallel` at a time, newest first. */
export async function inQuarters<T>(
  period: OverviewPeriod,
  parallel: number,
  load: (quarter: { from: string; to: string }) => Promise<T>,
): Promise<T[]> {
  const pending = quarters(period.from, period.to);
  const results: T[] = new Array(pending.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(parallel, pending.length) }, async () => {
      while (next < pending.length) {
        const index = next++;
        results[index] = await load(pending[index]!);
      }
    }),
  );
  return results;
}

/** Drops repeats, in case a record sits on the boundary of two quarters. */
export function unique<T>(items: T[], key: (item: T) => string): T[] {
  const seen = new Set<string>();
  return items.filter((item) => !seen.has(key(item)) && seen.add(key(item)));
}

export function within(
  date: string | null | undefined,
  period: OverviewPeriod,
) {
  const day = date?.slice(0, 10);
  return day !== undefined && day >= period.from && day <= period.to;
}

export function isoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}
