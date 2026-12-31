// Shared transport for the public-data clients: retries, timeouts, and the
// error type callers see when a source refuses a request.

export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

export interface TransportOptions {
  /** Replaces the global fetch, mainly for tests. */
  fetch?: FetchLike;
  /** Waits between retries; tests pass one that resolves at once. */
  sleep?: (ms: number) => Promise<void>;
  /** Retries after the first attempt for throttled or failing responses. */
  retries?: number;
  /**
   * Timeout for each attempt; 0 leaves it to `fetch`, for a caller whose
   * `fetch` may first wait for a register's quota.
   */
  timeoutMs?: number;
}

export class SourceHttpError extends Error {
  readonly source: string;
  readonly status: number;
  readonly url: string;
  /** The start of the response body, for diagnosis. */
  readonly body: string;

  constructor(source: string, status: number, url: string, body: string) {
    super(`${source} responded ${status} for ${url}`);
    this.name = "SourceHttpError";
    this.source = source;
    this.status = status;
    this.url = url;
    this.body = body;
  }
}

// GEMI answers 503 when overloaded and the public GEMI site answers 429 to
// back-to-back requests, so both are worth waiting out.
const RETRYABLE_STATUSES = new Set([429, 500, 502, 503, 504]);

/**
 * How long to wait out a 429 that does not say for how long. KIMDIS refuses
 * for up to 20 seconds at a time and Diavgeia for less (31 December 2026).
 */
const THROTTLED_FOR_MS = 40_000;
const MAX_THROTTLED_WAIT_MS = 4_000;

export async function send(
  url: string,
  init: RequestInit,
  options: TransportOptions = {},
): Promise<Response> {
  const doFetch = options.fetch ?? fetch;
  const sleep = options.sleep ?? defaultSleep;
  const retries = options.retries ?? 4;
  const timeoutMs = options.timeoutMs ?? 30_000;
  let throttledFor = 0;

  for (let attempt = 0; ; attempt++) {
    let response: Response;
    try {
      response = await doFetch(
        url,
        timeoutMs > 0
          ? { ...init, signal: AbortSignal.timeout(timeoutMs) }
          : init,
      );
    } catch (error) {
      // A dropped connection or a timeout is worth another try; a caller's
      // cancellation (AbortError) is not.
      if (isAbort(error) || attempt >= retries) throw error;
      await sleep(Math.min(1000 * 2 ** attempt, 30_000));
      continue;
    }
    if (
      response.status === 429 &&
      !response.headers.has("retry-after") &&
      retries > 0
    ) {
      if (throttledFor >= THROTTLED_FOR_MS) return response;
      await response.body?.cancel();
      const delay = Math.min(1000 + throttledFor, MAX_THROTTLED_WAIT_MS);
      await sleep(delay);
      throttledFor += delay;
      // Being told to slow down is not a failure, so no retry is spent.
      attempt--;
      continue;
    }
    if (!RETRYABLE_STATUSES.has(response.status) || attempt >= retries) {
      return response;
    }
    await response.body?.cancel();
    await sleep(retryDelayMs(response, attempt));
  }
}

/** Parses a successful response's JSON body, or throws SourceHttpError. */
export async function readJson(
  source: string,
  url: string,
  response: Response,
): Promise<unknown> {
  return JSON.parse(await readText(source, url, response));
}

/** A successful response's body as text, or throws SourceHttpError. */
export async function readText(
  source: string,
  url: string,
  response: Response,
): Promise<string> {
  const text = await response.text();
  if (!response.ok) {
    throw new SourceHttpError(source, response.status, url, text.slice(0, 500));
  }
  return text;
}

function isAbort(error: unknown): boolean {
  return error instanceof Error && error.name === "AbortError";
}

function retryDelayMs(response: Response, attempt: number): number {
  // Retry-After may also be an HTTP date; that falls back to backoff.
  const seconds = Number(response.headers.get("retry-after"));
  if (Number.isFinite(seconds) && seconds > 0) {
    return Math.min(seconds, 60) * 1000;
  }
  return Math.min(1000 * 2 ** attempt, 30_000);
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
