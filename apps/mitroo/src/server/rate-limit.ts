// Keeps one caller of the hosted mitroo from using up its free allowances or
// reading the register out. Vercel runs several instances at once, so they
// share a count in Upstash Redis. Without it, or once its free allowance is
// used up, each instance goes by its own count and nothing stops working.

const MINUTE = 60_000;
/** Slower than this, a call goes on without the shared count. */
const REDIS_TIMEOUT_MS = 1_000;

/** Adds one to a count that is forgotten soon after its minute. */
export type SharedCount = (key: string) => Promise<number>;

/** Whether this caller may go on, for at most `perMinute` calls each. */
export function createRateLimit({
  name,
  perMinute,
  shared,
  now = Date.now,
}: {
  /** Keeps the counts of one limit apart from another's. */
  name: string;
  perMinute: number;
  shared?: SharedCount;
  now?: () => number;
}): (caller: string) => Promise<boolean> {
  let minute = 0;
  let calls = new Map<string, number>();
  let sharedFailed = false;
  return async (caller) => {
    const current = Math.floor(now() / MINUTE);
    if (current !== minute) {
      minute = current;
      calls = new Map();
      sharedFailed = false;
    }
    const count = (calls.get(caller) ?? 0) + 1;
    calls.set(caller, count);
    // Someone already over costs no more of the shared count's allowance.
    if (count > perMinute) return false;
    if (!shared || sharedFailed) return true;
    try {
      const everywhere = await shared(`${name}:${current}:${caller}`);
      if (everywhere <= perMinute) return true;
      if (current === minute) calls.set(caller, perMinute);
      return false;
    } catch {
      // Not asked again this minute, so a slow Redis does not slow every call.
      sharedFailed = true;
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
  return async (key) => {
    const response = await fetch(new URL("/pipeline", url), {
      method: "POST",
      headers: { authorization: `Bearer ${token}` },
      body: JSON.stringify([
        ["INCR", key],
        ["EXPIRE", key, (2 * MINUTE) / 1000],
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
