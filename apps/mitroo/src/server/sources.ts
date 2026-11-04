import {
  createDiavgeiaClient,
  type DiavgeiaClient,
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
  const baseFetch: FetchLike =
    options.fetch ?? ((url, init) => fetch(url, init));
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
      withSignal: build,
    };
  }

  return build();
}
