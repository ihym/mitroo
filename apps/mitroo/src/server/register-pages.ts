// Reads GEMI's register a page at a time, slowly enough to leave some of the
// key's quota for whoever else uses it.

import type { GemiClient } from "@mitroo/sources/gemi";

export type Register = Pick<GemiClient, "listMetadata" | "scanCompanies">;
export type RegisterPage = Awaited<ReturnType<GemiClient["scanCompanies"]>>;

/** GEMI allows 8 requests a minute; 6 leave some for whoever has the key. */
const PAGE_EVERY_MS = 10_000;
const MAX_FAILURES = 10;
const RETRY_MS = 60_000;

export interface PagesOptions {
  gemi: Register;
  /** Legal forms to leave out. */
  without?: number[];
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
}

export async function registerPages({
  gemi,
  without = [],
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  now = Date.now,
}: PagesOptions): Promise<(offset: number) => Promise<RegisterPage>> {
  // GEMI wants at least one filter, so all of the register is all its forms.
  const legalTypes = (await gemi.listMetadata("legalTypes"))
    .map((type) => Number(type.id))
    .filter((id) => !without.includes(id));
  if (!legalTypes.length) throw new Error("GEMI listed no legal forms.");

  return async (offset) => {
    for (let failures = 1; ; failures++) {
      const started = now();
      try {
        // By GEMI number, so new companies join at the end.
        const page = await gemi.scanCompanies({
          legalTypes,
          sortBy: "+arGemi",
          offset,
        });
        if (!page.companies.length) throw new Error("GEMI sent an empty page.");
        const numbers = page.companies.map((company) => company.arGemi);
        if (numbers.some((number, i) => i > 0 && number <= numbers[i - 1]!)) {
          throw new Error("GEMI's companies are not in order.");
        }
        await sleep(Math.max(0, PAGE_EVERY_MS - (now() - started)));
        return page;
      } catch (error) {
        if (failures >= MAX_FAILURES) throw error;
        await sleep(RETRY_MS);
      }
    }
  };
}
