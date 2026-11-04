import { describe, expect, it } from "vitest";
import { createSources } from "./sources";

describe("createSources", () => {
  it("ties every register request to the caller's signal", async () => {
    const signals: AbortSignal[] = [];
    const sources = createSources({
      fetch: async (_url, init) => {
        if (init?.signal) signals.push(init.signal);
        return Response.json(
          { message: "No contracts found" },
          { status: 404 },
        );
      },
    });
    const controller = new AbortController();

    await sources.withSignal(controller.signal).kimdis.searchContracts({});
    controller.abort();

    expect(signals).toHaveLength(1);
    expect(signals[0]?.aborted).toBe(true);
  });
});
