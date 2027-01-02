import { createAadeClient, type AadeDebtorList } from "@mitroo/sources/aade";
import {
  createDiavgeiaClient,
  type DiavgeiaClient,
  type DiavgeiaOrganization,
} from "@mitroo/sources/diavgeia";
import {
  createGemiClient,
  GEMI_BASE_URL,
  type GemiClient,
} from "@mitroo/sources/gemi";
import { send, SourceHttpError, type FetchLike } from "@mitroo/sources/http";
import { createKimdisClient, type KimdisClient } from "@mitroo/sources/kimdis";
import { listLiveCompanies } from "./companies";
import type { CompanyNames } from "./company-names";
import type { DocumentTexts } from "./document-texts";
import type { CompanyFilters, CompanyPage } from "./gemi-filters";

/** What the tools ask of GEMI, or of a copy of it (gemi-copy.ts). */
export interface Gemi extends Pick<
  GemiClient,
  "searchCompanies" | "getCompany" | "getCompanyDocuments" | "listMetadata"
> {
  listCompanies(
    filters: CompanyFilters,
    page: { offset: number; size: number },
  ): Promise<CompanyPage>;
  /**
   * GEMI's own search compares whole names, so one word misses companies with
   * much longer ones: the first words of 14 trading names brought 27 of the 78
   * companies starting with them, and the first two words 6 of 7 (checked 2
   * January 2027). Searching a copy finds any word.
   */
  comparesWholeNames?: boolean;
}

export interface Sources {
  /** Null without a GEMI API key or a copy of the register. */
  gemi: Gemi | null;
  /** Finds companies by any word of their name, without asking GEMI. */
  companyNames?: CompanyNames;
  /** GEMI itself, for jobs that read the whole register. */
  liveGemi: GemiClient | null;
  kimdis: KimdisClient;
  diavgeia: DiavgeiaClient;
  /** Diavgeia's decision type labels, fetched once per process. */
  decisionTypeLabels(): Promise<Map<string, string>>;
  /** Every active public body on Diavgeia, fetched once per process. */
  organizations(): Promise<DiavgeiaOrganization[]>;
  /**
   * ΑΑΔΕ's list of legal entities with large overdue debts, kept for a day.
   * Not tied to a caller's signal: a download one call gives up on still
   * serves the next.
   */
  debtors(): Promise<AadeDebtorList>;
  /**
   * A PDF from a register, with the same retries, limits and cancellation
   * as every other request. Null when the register has no such document.
   */
  fetchDocument(url: string): Promise<Uint8Array | null>;
  /**
   * Text saved from earlier reads, and the list of public bodies; null
   * without a database to hold it.
   */
  documentTexts: DocumentTexts | null;
  /**
   * The same registers with every request also tied to `signal`, so a tool
   * call the client cancels, or a lookup past its deadline, stops fetching,
   * waits included. The label cache is shared.
   */
  withSignal(signal: AbortSignal): Sources;
  /**
   * How long to wait for GEMI now: `usual`, or for a minute after it missed
   * a deadline only `GEMI_SHORT_WAIT_MS`, enough to answer from the cache,
   * so an outage costs each call seconds rather than the whole deadline.
   */
  gemiWait(usual: number): number;
  /** Notes whether GEMI met its deadline; an answer ends the short waits. */
  gemiAnswered(onTime: boolean): void;
}

/** GEMI's wait just after it missed a deadline. */
export const GEMI_SHORT_WAIT_MS = 3_000;
/** How long short waits last after a miss. */
const GEMI_RECOVERY_MS = 60_000;

/** ΑΑΔΕ publishes about once a year; a long-running server checks daily. */
const DEBTORS_TTL_MS = 24 * 60 * 60_000;

/** What the list of public bodies is saved under. */
const ORGANIZATIONS = "https://diavgeia.gov.gr/opendata/organizations.json";

export function createSources(options: {
  gemiApiKey?: string;
  /** Answers in place of GEMI. */
  gemiCopy?: Gemi;
  companyNames?: CompanyNames;
  /** A saved list of debtors, in place of asking ΑΑΔΕ. */
  savedDebtors?: () => Promise<AadeDebtorList>;
  documentTexts?: DocumentTexts;
  /** Another GEMI API, such as a local fake for previews; GEMI's own otherwise. */
  gemiBaseUrl?: string;
  /** The network, replaced in tests. */
  fetch?: FetchLike;
  /** Answers requests it holds, so they skip the limits below. */
  cache?: { wrap(fetch: FetchLike): FetchLike };
  /** Waits between retries and for quotas; tests pass one that resolves at once. */
  sleep?: (ms: number) => Promise<void>;
}): Sources {
  const network = limitPerHost(
    paceByQuota(
      withTimeout(
        options.fetch ?? ((url, init) => fetch(url, init)),
        new URL(options.gemiBaseUrl ?? GEMI_BASE_URL).hostname,
      ),
      options.sleep,
    ),
  );
  const baseFetch = options.cache ? options.cache.wrap(network) : network;
  const labelClient = createDiavgeiaClient({
    fetch: baseFetch,
    sleep: options.sleep,
    timeoutMs: 0,
  });
  let labels: Promise<Map<string, string>> | undefined;

  function decisionTypeLabels() {
    labels ??= labelClient
      .listDecisionTypes()
      .then((types) => new Map(types.map((type) => [type.uid, type.label])))
      .catch((error: unknown) => {
        // Retry on the next call instead of caching the failure.
        labels = undefined;
        throw error;
      });
    return labels;
  }

  // Shared by every tool call this process serves.
  let gemiMissedAt = Number.NEGATIVE_INFINITY;

  let organizations: Promise<DiavgeiaOrganization[]> | undefined;
  function listOrganizations() {
    organizations ??= readOrganizations().catch((error: unknown) => {
      organizations = undefined;
      throw error;
    });
    return organizations;
  }

  /**
   * Diavgeia takes 16 to 23 seconds to send the list (measured 30 December
   * 2026), and a hosted mitroo starts with an empty disk, so it is saved
   * beside the documents, for as long as they are.
   */
  async function readOrganizations(): Promise<DiavgeiaOrganization[]> {
    const saved = await options.documentTexts?.find(ORGANIZATIONS);
    const earlier = saved?.pages[0];
    if (earlier && saved.fresh) return JSON.parse(earlier);
    try {
      const list = await labelClient.listOrganizations();
      await options.documentTexts?.save(ORGANIZATIONS, [JSON.stringify(list)]);
      return list;
    } catch (error) {
      // Last month's list beats none.
      if (earlier) return JSON.parse(earlier);
      throw error;
    }
  }

  const aade = createAadeClient({
    fetch: baseFetch,
    sleep: options.sleep,
    timeoutMs: 0,
  });
  let debtors: { list: Promise<AadeDebtorList>; since: number } | undefined;
  function listDebtors() {
    if (!debtors || Date.now() - debtors.since > DEBTORS_TTL_MS) {
      const loading = {
        list: (options.savedDebtors ?? aade.getDebtorList)(),
        since: Date.now(),
      };
      loading.list.catch(() => {
        if (debtors === loading) debtors = undefined;
      });
      debtors = loading;
    }
    return debtors.list;
  }

  function build(signal?: AbortSignal): Sources {
    const transport = {
      fetch: signal
        ? (url: string, init?: RequestInit) =>
            baseFetch(url, {
              ...init,
              // Keep the per-attempt timeout the clients set.
              signal: init?.signal
                ? AbortSignal.any([init.signal, signal])
                : signal,
            })
        : baseFetch,
      sleep: options.sleep,
      // Each attempt is timed once it reaches the network (withTimeout).
      timeoutMs: 0,
    };
    const liveGemi = options.gemiApiKey
      ? createGemiClient({
          apiKey: options.gemiApiKey,
          baseUrl: options.gemiBaseUrl,
          ...transport,
        })
      : null;
    return {
      gemi:
        options.gemiCopy ??
        (liveGemi && {
          ...liveGemi,
          comparesWholeNames: true,
          listCompanies: (filters, page) =>
            listLiveCompanies(liveGemi, filters, page),
        }),
      companyNames: options.companyNames,
      liveGemi,
      kimdis: createKimdisClient(transport),
      diavgeia: createDiavgeiaClient(transport),
      decisionTypeLabels,
      organizations: listOrganizations,
      debtors: listDebtors,
      documentTexts: options.documentTexts ?? null,
      async fetchDocument(url) {
        // GEMI wants the key for its files too; no other register may see it.
        const gemiFile =
          new URL(url).origin ===
          new URL(options.gemiBaseUrl ?? GEMI_BASE_URL).origin;
        const diavgeia = new URL(url).hostname === "diavgeia.gov.gr";
        const response = await send(
          url,
          {
            // Without a decision's PDF, Diavgeia sends you to its old server,
            // which never answers (checked 30 December 2026).
            redirect: diavgeia ? "manual" : "follow",
            headers: {
              accept: "application/pdf",
              ...(gemiFile &&
                options.gemiApiKey && { api_key: options.gemiApiKey }),
            },
          },
          transport,
        );
        const noPdf =
          response.status === 404 ||
          response.headers
            .get("location")
            ?.includes("//static.old.diavgeia.gov.gr/");
        if (noPdf) {
          await response.body?.cancel();
          return null;
        }
        if (!response.ok) {
          throw new SourceHttpError(
            new URL(url).hostname,
            response.status,
            url,
            (await response.text()).slice(0, 500),
          );
        }
        const size = Number(response.headers.get("content-length"));
        if (size > MAX_DOCUMENT_BYTES) {
          await response.body?.cancel();
          throw new Error("The document is larger than 20 MB");
        }
        return new Uint8Array(await response.arrayBuffer());
      },
      withSignal: (next) =>
        build(signal ? AbortSignal.any([signal, next]) : next),
      gemiWait: (usual) =>
        Date.now() - gemiMissedAt < GEMI_RECOVERY_MS
          ? Math.min(usual, GEMI_SHORT_WAIT_MS)
          : usual,
      gemiAnswered(onTime) {
        if (onTime) {
          gemiMissedAt = Number.NEGATIVE_INFINITY;
          return;
        }
        // A short wait often runs out on the quota alone. Counting it as a new
        // miss would keep the waits short for as long as someone kept asking.
        const lastShortWaitEnds =
          gemiMissedAt + GEMI_RECOVERY_MS + GEMI_SHORT_WAIT_MS;
        if (Date.now() > lastShortWaitEnds) gemiMissedAt = Date.now();
      },
    };
  }

  return build();
}

/** Documents beyond this are refused rather than read into memory. */
const MAX_DOCUMENT_BYTES = 20 * 1024 * 1024;

/** How long one attempt may take once it is sent. */
const ATTEMPT_TIMEOUT_MS = 30_000;
/**
 * GEMI's, longer: overloaded, its searches took 43 to 56 seconds (checked
 * 20 November 2026), so a 30-second limit cut off every attempt and its
 * answer never came, not even for the cache.
 */
const GEMI_ATTEMPT_TIMEOUT_MS = 90_000;

function withTimeout(fetch: FetchLike, slowHost: string): FetchLike {
  return (url, init) => {
    const timeout = AbortSignal.timeout(
      new URL(url).hostname === slowHost
        ? GEMI_ATTEMPT_TIMEOUT_MS
        : ATTEMPT_TIMEOUT_MS,
    );
    return fetch(url, {
      ...init,
      signal: init?.signal ? AbortSignal.any([init.signal, timeout]) : timeout,
    });
  };
}

/**
 * Holds requests to a register that reports its quota in RateLimit headers
 * until its window resets, so a burst waits instead of being refused. GEMI
 * allows 8 requests a minute per key, counted in fixed one-minute windows;
 * registers without the headers are not slowed. Requests in flight count
 * against what is left, since the register has not counted them yet.
 */
export function paceByQuota(
  fetch: FetchLike,
  sleep: (ms: number) => Promise<void> = (ms) =>
    new Promise((resolve) => setTimeout(resolve, ms)),
  now: () => number = Date.now,
): FetchLike {
  const quotas = new Map<string, { remaining: number; resetAt: number }>();
  return async (url, init) => {
    const host = new URL(url).hostname;
    let taken: { remaining: number } | undefined;
    for (;;) {
      const quota = quotas.get(host);
      if (!quota || quota.resetAt <= now()) break;
      if (quota.remaining > 0) {
        quota.remaining--;
        taken = quota;
        break;
      }
      await Promise.race([
        sleep(quota.resetAt - now()),
        whenAborted(init?.signal),
      ]);
    }
    const response = await fetch(url, init);
    const remaining = Number(response.headers.get("ratelimit-remaining"));
    const reset = Number(response.headers.get("ratelimit-reset"));
    if (!response.headers.has("ratelimit-remaining")) {
      // Not counted, such as GEMI's file downloads: give the place back.
      if (taken) taken.remaining++;
    } else if (Number.isFinite(remaining) && Number.isFinite(reset)) {
      const resetAt = now() + reset * 1000;
      const previous = quotas.get(host);
      // Within the same window, trust whichever count is lower: an earlier
      // response cannot know about requests sent after it.
      const sameWindow =
        previous && Math.abs(previous.resetAt - resetAt) < 2000;
      quotas.set(host, {
        remaining: sameWindow
          ? Math.min(previous.remaining, remaining)
          : remaining,
        resetAt,
      });
    }
    return response;
  };
}

/** Requests in flight to one register at a time, across every running tool. */
const MAX_IN_FLIGHT = 4;

/**
 * Queues requests beyond `MAX_IN_FLIGHT` per host, so a comparison of four
 * companies does not fire dozens at a register at once and get refused. It
 * sits under the cache, so answers the cache holds never queue.
 */
function limitPerHost(fetch: FetchLike): FetchLike {
  const hosts = new Map<string, { active: number; waiting: (() => void)[] }>();
  return async (url, init) => {
    const host = new URL(url).hostname;
    let slots = hosts.get(host);
    if (!slots) {
      slots = { active: 0, waiting: [] };
      hosts.set(host, slots);
    }
    if (slots.active >= MAX_IN_FLIGHT) {
      let turn!: () => void;
      const queued = new Promise<void>((resolve) => {
        turn = resolve;
        slots.waiting.push(resolve);
      });
      try {
        await Promise.race([queued, whenAborted(init?.signal)]);
      } catch (error) {
        // Given up: leave the queue rather than take a place later.
        slots.waiting.splice(slots.waiting.indexOf(turn), 1);
        throw error;
      }
    }
    slots.active++;
    try {
      return await fetch(url, init);
    } finally {
      slots.active--;
      slots.waiting.shift()?.();
    }
  };
}

/** Rejects when `signal` aborts, so a wait ends with the request it is for. */
function whenAborted(signal?: AbortSignal | null): Promise<never> {
  const stop = new Promise<never>((_, reject) => {
    if (signal?.aborted) reject(signal.reason);
    signal?.addEventListener("abort", () => reject(signal.reason), {
      once: true,
    });
  });
  // Raced against a wait that usually wins, so never left unhandled.
  stop.catch(() => {});
  return stop;
}
