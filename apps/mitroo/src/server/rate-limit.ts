// Keeps one caller of the hosted mitroo from using up its free allowances or
// reading the register out. Vercel runs several instances at once, so they
// share a count in Upstash Redis. Without it, or once its free allowance is
// used up, each instance goes by its own count and nothing stops working.

const MINUTE = 60_000;
/** Slower than this, a call goes on without the shared count. */
const REDIS_TIMEOUT_MS = 1_000;

/** Adds one to a count that is forgotten `keepSeconds` after its last call. */
export type SharedCount = (key: string, keepSeconds: number) => Promise<number>;

/** The stretch of time a limit covers. */
export interface Period {
  /** A name for the period a moment falls in. */
  at: (time: number) => string;
  /** How long a shared count is kept: at least the whole period. */
  keepSeconds: number;
}

export const PER_MINUTE: Period = {
  at: (time) => String(Math.floor(time / MINUTE)),
  keepSeconds: 2 * 60,
};

const athensDate = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/Athens",
});

/** From midnight to midnight, Greek time. */
export const PER_DAY: Period = {
  at: (time) => athensDate.format(time),
  // The day the clocks go back has 25 hours.
  keepSeconds: 25 * 60 * 60,
};

/** Whether this caller may go on, for at most `limit` calls each a period. */
export function createRateLimit({
  name,
  limit,
  period,
  shared,
  now = Date.now,
}: {
  /** Keeps the counts of one limit apart from another's. */
  name: string;
  limit: number;
  period: Period;
  shared?: SharedCount;
  now?: () => number;
}): (caller: string) => Promise<boolean> {
  let started = "";
  let calls = new Map<string, number>();
  let askSharedFrom = 0;
  return async (caller) => {
    const current = period.at(now());
    if (current !== started) {
      started = current;
      calls = new Map();
    }
    const count = (calls.get(caller) ?? 0) + 1;
    calls.set(caller, count);
    // Someone already over costs no more of the shared count's allowance.
    if (count > limit) return false;
    if (!shared || now() < askSharedFrom) return true;
    try {
      const everywhere = await shared(
        `${name}:${current}:${caller}`,
        period.keepSeconds,
      );
      if (everywhere <= limit) return true;
      if (current === started) calls.set(caller, limit);
      return false;
    } catch {
      // Not asked again for a minute, so a slow Redis does not slow every call.
      askSharedFrom = now() + MINUTE;
      return true;
    }
  };
}

/** Counts in Upstash Redis over HTTP, with two commands a call. */
export function countInUpstash({
  url,
  token,
  fetch = globalThis.fetch,
}: {
  url: string;
  token: string;
  fetch?: typeof globalThis.fetch;
}): SharedCount {
  return async (key, keepSeconds) => {
    const response = await fetch(new URL("/pipeline", url), {
      method: "POST",
      headers: { authorization: `Bearer ${token}` },
      body: JSON.stringify([
        ["INCR", key],
        ["EXPIRE", key, keepSeconds],
      ]),
      signal: AbortSignal.timeout(REDIS_TIMEOUT_MS),
    });
    const [added] = (await response.json()) as { result?: unknown }[];
    if (!response.ok || typeof added?.result !== "number") {
      throw new Error(`Upstash answered HTTP ${response.status}`);
    }
    return added.result;
  };
}
