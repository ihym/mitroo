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
}

export function createSources(options: {
  gemiApiKey?: string;
  fetch?: FetchLike;
}): Sources {
  const transport = options.fetch ? { fetch: options.fetch } : {};
  const diavgeia = createDiavgeiaClient(transport);
  let labels: Promise<Map<string, string>> | undefined;

  return {
    gemi: options.gemiApiKey
      ? createGemiClient({ apiKey: options.gemiApiKey, ...transport })
      : null,
    kimdis: createKimdisClient(transport),
    diavgeia,
    decisionTypeLabels() {
      labels ??= diavgeia
        .listDecisionTypes()
        .then((types) => new Map(types.map((type) => [type.uid, type.label])))
        .catch((error: unknown) => {
          // Retry on the next call instead of caching the failure.
          labels = undefined;
          throw error;
        });
      return labels;
    },
  };
}
