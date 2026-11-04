import {
  createDiavgeiaClient,
  type DiavgeiaClient,
  type DiavgeiaOrganization,
} from "@mitroo/sources/diavgeia";
import { createGemiClient, type GemiClient } from "@mitroo/sources/gemi";
import { send, SourceHttpError, type FetchLike } from "@mitroo/sources/http";
import { createKimdisClient, type KimdisClient } from "@mitroo/sources/kimdis";

export interface Sources {
  /** Null until a GEMI API key is configured. */
  gemi: GemiClient | null;
  kimdis: KimdisClient;
  diavgeia: DiavgeiaClient;
  /** Diavgeia's decision type labels, fetched once per process. */
  decisionTypeLabels(): Promise<Map<string, string>>;
  /** Every active public body on Diavgeia, fetched once per process. */
  organizations(): Promise<DiavgeiaOrganization[]>;
  /**
   * A PDF from a register, with the same retries, limits and cancellation
   * as every other request. Null when the register has no such document.
   */
  fetchDocument(url: string): Promise<Uint8Array | null>;
  /**
   * The same registers with every request tied to `signal`, so a tool call
   * the client cancels stops fetching. The label cache is shared.
   */
  withSignal(signal: AbortSignal): Sources;
}

export function createSources(options: {
  gemiApiKey?: string;
  /** Another GEMI API, such as a local fake for previews; GEMI's own otherwise. */
  gemiBaseUrl?: string;
  fetch?: FetchLike;
  /** Waits between retries; tests pass one that resolves at once. */
  sleep?: (ms: number) => Promise<void>;
}): Sources {
  const baseFetch = limitPerHost(
    options.fetch ?? ((url, init) => fetch(url, init)),
  );
  const labelClient = createDiavgeiaClient({
    fetch: baseFetch,
    sleep: options.sleep,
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

  let organizations: Promise<DiavgeiaOrganization[]> | undefined;
  function listOrganizations() {
    organizations ??= labelClient
      .listOrganizations()
      .catch((error: unknown) => {
        organizations = undefined;
        throw error;
      });
    return organizations;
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
    };
    return {
      gemi: options.gemiApiKey
        ? createGemiClient({
            apiKey: options.gemiApiKey,
            baseUrl: options.gemiBaseUrl,
            ...transport,
          })
        : null,
      kimdis: createKimdisClient(transport),
      diavgeia: createDiavgeiaClient(transport),
      decisionTypeLabels,
      organizations: listOrganizations,
      async fetchDocument(url) {
        const response = await send(
          url,
          { headers: { accept: "application/pdf" } },
          transport,
        );
        if (response.status === 404) {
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
      withSignal: build,
    };
  }

  return build();
}

/** Documents beyond this are refused rather than read into memory. */
const MAX_DOCUMENT_BYTES = 20 * 1024 * 1024;

/** Requests in flight to one register at a time, across every running tool. */
const MAX_IN_FLIGHT = 4;

/**
 * Queues requests beyond `MAX_IN_FLIGHT` per host, so a comparison of four
 * companies does not fire dozens at a register at once and get refused.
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
      await new Promise<void>((resolve) => slots.waiting.push(resolve));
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
