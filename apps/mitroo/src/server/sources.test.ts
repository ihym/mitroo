import { GEMI_BASE_URL } from "@mitroo/sources/gemi";
import { describe, expect, it, vi } from "vite-plus/test";
import { createDocumentTexts } from "./document-texts";
import { createSchema, openDatabaseFile } from "./gemi-db";
import { createSources, GEMI_SHORT_WAIT_MS, paceByQuota } from "./sources";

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

  it("waits only briefly for GEMI just after it missed a deadline", () => {
    const sources = createSources({ gemiApiKey: "test" });
    const call = sources.withSignal(new AbortController().signal);
    expect(sources.gemiWait(40_000)).toBe(40_000);

    call.gemiAnswered(false);
    // Every tool call shares it, not only the one that saw the miss.
    expect(sources.gemiWait(40_000)).toBe(GEMI_SHORT_WAIT_MS);

    sources.gemiAnswered(true);
    expect(call.gemiWait(40_000)).toBe(40_000);
  });

  it("waits in full again a minute after a miss, even if asked meanwhile", () => {
    vi.useFakeTimers();
    try {
      const sources = createSources({ gemiApiKey: "test" });
      sources.gemiAnswered(false);

      // Asked just before the minute is up, and the short wait runs out too.
      vi.advanceTimersByTime(59_000);
      expect(sources.gemiWait(40_000)).toBe(GEMI_SHORT_WAIT_MS);
      vi.advanceTimersByTime(GEMI_SHORT_WAIT_MS);
      sources.gemiAnswered(false);
      expect(sources.gemiWait(40_000)).toBe(40_000);

      // A full wait that runs out is a new miss.
      vi.advanceTimersByTime(40_000);
      sources.gemiAnswered(false);
      expect(sources.gemiWait(40_000)).toBe(GEMI_SHORT_WAIT_MS);
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps at most four requests in flight to one register", async () => {
    let active = 0;
    let peak = 0;
    const sources = createSources({
      fetch: async () => {
        peak = Math.max(peak, ++active);
        await new Promise((resolve) => setTimeout(resolve, 10));
        active--;
        return Response.json(
          { message: "No contracts found" },
          { status: 404 },
        );
      },
    });

    await Promise.all(
      Array.from({ length: 10 }, () => sources.kimdis.searchContracts({})),
    );

    expect(peak).toBe(4);
  });
});

describe("paceByQuota", () => {
  function register(limit: number, windowMs: number, clock: { now: number }) {
    const sent: number[] = [];
    let windowStart = 0;
    let used = 0;
    const fetch = async () => {
      if (clock.now >= windowStart + windowMs) {
        windowStart = clock.now - (clock.now % windowMs);
        used = 0;
      }
      if (used >= limit) return new Response("", { status: 429 });
      used++;
      sent.push(clock.now);
      return Response.json([], {
        headers: {
          "RateLimit-Remaining": String(limit - used),
          "RateLimit-Reset": String(
            (windowStart + windowMs - clock.now) / 1000,
          ),
        },
      });
    };
    return { fetch, sent };
  }

  it("lets a burst within the quota through at once", async () => {
    const clock = { now: 0 };
    const { fetch, sent } = register(8, 60_000, clock);
    const paced = paceByQuota(
      fetch,
      async () => {},
      () => clock.now,
    );

    for (let index = 0; index < 8; index++) {
      await paced("https://gemi.example/companies");
    }

    expect(sent).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);
  });

  it("waits for the window to reset once the quota is used", async () => {
    const clock = { now: 5_000 };
    const { fetch, sent } = register(8, 60_000, clock);
    const sleep = async (ms: number) => {
      clock.now += ms;
    };
    const paced = paceByQuota(fetch, sleep, () => clock.now);

    const statuses = [];
    for (let index = 0; index < 10; index++) {
      statuses.push((await paced("https://gemi.example/companies")).status);
    }

    expect(statuses.every((status) => status === 200)).toBe(true);
    expect(sent.slice(7)).toEqual([5_000, 60_000, 60_000]);
  });

  it("gives the place back when an answer is not counted", async () => {
    const clock = { now: 0 };
    const { fetch, sent } = register(8, 60_000, clock);
    const downloads: string[] = [];
    const paced = paceByQuota(
      async (url) => {
        if (!url.includes("/downloadFile")) return fetch();
        downloads.push(url);
        return new Response("%PDF");
      },
      async () => {},
      () => clock.now,
    );

    await paced("https://gemi.example/companies");
    for (let index = 0; index < 10; index++) {
      await paced("https://gemi.example/downloadFile?elementId=1");
    }
    for (let index = 0; index < 7; index++) {
      await paced("https://gemi.example/companies");
    }

    expect(downloads).toHaveLength(10);
    expect(sent).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);
  });

  it("stops waiting for the quota when its request is given up", async () => {
    const clock = { now: 0 };
    const { fetch } = register(1, 60_000, clock);
    // Waits for real; the abort below must end it long before a minute.
    const paced = paceByQuota(
      fetch,
      (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
      () => clock.now,
    );
    await paced("https://gemi.example/companies");

    const controller = new AbortController();
    const waiting = paced("https://gemi.example/companies", {
      signal: controller.signal,
    });
    controller.abort();

    await expect(waiting).rejects.toMatchObject({ name: "AbortError" });
  });

  it("does not slow a register that reports no quota", async () => {
    const sleep = vi.fn(async () => {});
    const paced = paceByQuota(async () => Response.json([]), sleep);

    for (let index = 0; index < 20; index++) {
      await paced("https://kimdis.example/contracts");
    }

    expect(sleep).not.toHaveBeenCalled();
  });
});

it("sends the GEMI key for GEMI's files and to no other register", async () => {
  const keys: (string | null)[] = [];
  const sources = createSources({
    gemiApiKey: "test-key",
    fetch: async (_url, init) => {
      keys.push(new Headers(init?.headers).get("api_key"));
      return new Response("%PDF");
    },
  });
  await sources.fetchDocument(`${GEMI_BASE_URL}/downloadFile?elementId=1`);
  await sources.fetchDocument("https://diavgeia.gov.gr/doc/1");
  expect(keys).toEqual(["test-key", null]);
});

it("reads the list of public bodies once for every process on a database", async () => {
  const db = openDatabaseFile(":memory:");
  await createSchema(db);
  const bodies = [{ uid: "1", label: "ΔΗΜΟΣ ΔΟΚΙΜΗΣ" }];
  const start = (fetch: () => Promise<Response>) =>
    createSources({ documentTexts: createDocumentTexts({ db }), fetch });

  await start(async () =>
    Response.json({ organizations: bodies }),
  ).organizations();
  const later = start(async () => {
    throw new Error("asked Diavgeia again");
  });

  expect(await later.organizations()).toEqual(bodies);
});
