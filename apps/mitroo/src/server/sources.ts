import {
  createDiavgeiaClient,
  type DiavgeiaClient,
  type DiavgeiaOrganization,
} from "@mitroo/sources/diavgeia";
import { createGemiClient, type GemiClient } from "@mitroo/sources/gemi";
import type { FetchLike } from "@mitroo/sources/http";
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
   * The same registers with every request tied to `signal`, so a tool call
   * the client cancels stops fetching. The label cache is shared.
   */
  withSignal(signal: AbortSignal): Sources;
}

export function createSources(options: {
  gemiApiKey?: string;
  fetch?: FetchLike;
}): Sources {
  const baseFetch = limitPerHost(
    options.fetch ?? ((url, init) => fetch(url, init)),
  );
  const labelClient = createDiavgeiaClient({ fetch: baseFetch });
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
    };
    return {
      gemi: options.gemiApiKey
        ? createGemiClient({ apiKey: options.gemiApiKey, ...transport })
        : null,
      kimdis: createKimdisClient(transport),
      diavgeia: createDiavgeiaClient(transport),
      decisionTypeLabels,
      organizations: listOrganizations,
      withSignal: build,
    };
  }

  return build();
}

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
