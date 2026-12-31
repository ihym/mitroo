// Asking GEMI about a list of companies within a tool call's time, for the
// searches that start from a list of companies that may fit.

import type { GemiCompany } from "@mitroo/sources/gemi";
import type { Gemi } from "./sources";

const AT_ONCE = 4;
/** Failures after which GEMI is not asked about more companies. */
const MAX_FAILURES = 3;

export interface Deadline {
  /** Resolves when time is up. */
  late: Promise<"late">;
  isLate(): boolean;
  clear(): void;
}

export function deadlineIn(ms: number): Deadline {
  let isLate = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<"late">((resolve) => {
    timer = setTimeout(() => {
      isLate = true;
      resolve("late");
    }, ms);
  });
  return { late, isLate: () => isLate, clear: () => clearTimeout(timer) };
}

/**
 * Reads the companies in the order given until time is up. Requests under way
 * by then still end in the cache, so asking again goes on from there.
 */
export async function checkCompanies(
  gemi: Gemi,
  numbers: number[],
  deadline: Deadline,
  onCompany: (company: GemiCompany) => void,
  isFull: () => boolean = () => false,
): Promise<{ checked: number; failure: unknown }> {
  let next = 0;
  let checked = 0;
  let failures = 0;
  let failure: unknown;
  const checkOneByOne = async () => {
    while (
      next < numbers.length &&
      !deadline.isLate() &&
      failures < MAX_FAILURES &&
      !isFull()
    ) {
      try {
        const company = await gemi.getCompany(numbers[next++]!);
        // The answer has gone out without it.
        if (deadline.isLate()) return;
        if (company) onCompany(company);
        checked++;
      } catch (error) {
        failures++;
        failure = error;
      }
    }
  };
  await Promise.race([
    Promise.all(Array.from({ length: AT_ONCE }, checkOneByOne)),
    deadline.late,
  ]);
  return { checked, failure };
}
