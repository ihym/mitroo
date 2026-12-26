import { describe, expect, it, vi } from "vite-plus/test";
import { readJson, send, SourceHttpError } from "./http";

const noSleep = vi.fn(async () => {});

describe("send", () => {
  it("waits out a 429 using Retry-After, then returns the response", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(
        new Response("slow down", {
          status: 429,
          headers: { "retry-after": "3" },
        }),
      )
      .mockResolvedValueOnce(Response.json({ ok: true }));

    const response = await send(
      "https://example.test",
      {},
      {
        fetch,
        sleep: noSleep,
      },
    );

    expect(response.status).toBe(200);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(noSleep).toHaveBeenCalledWith(3000);
  });

  it("gives up after the retry budget and returns the last response", async () => {
    const fetch = vi.fn(async () => new Response("down", { status: 503 }));

    const response = await send(
      "https://example.test",
      {},
      {
        fetch,
        sleep: noSleep,
        retries: 2,
      },
    );

    expect(response.status).toBe(503);
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it("retries a dropped connection but not a cancellation", async () => {
    const dropped = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("fetch failed"))
      .mockResolvedValueOnce(Response.json({ ok: true }));
    const response = await send(
      "https://example.test",
      {},
      { fetch: dropped, sleep: noSleep },
    );
    expect(response.status).toBe(200);
    expect(dropped).toHaveBeenCalledTimes(2);

    const cancelled = vi
      .fn()
      .mockRejectedValue(new DOMException("aborted", "AbortError"));
    await expect(
      send("https://example.test", {}, { fetch: cancelled, sleep: noSleep }),
    ).rejects.toThrow("aborted");
    expect(cancelled).toHaveBeenCalledTimes(1);
  });

  it("does not retry a client error", async () => {
    const fetch = vi.fn(async () => new Response("bad", { status: 400 }));

    await send("https://example.test", {}, { fetch, sleep: noSleep });

    expect(fetch).toHaveBeenCalledTimes(1);
  });
});

describe("readJson", () => {
  it("throws SourceHttpError with the status and the start of the body", async () => {
    const response = new Response('{"message":"Unauthorized"}', {
      status: 401,
    });

    const error = await readJson(
      "GEMI",
      "https://example.test",
      response,
    ).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(SourceHttpError);
    expect(error).toMatchObject({
      source: "GEMI",
      status: 401,
      body: '{"message":"Unauthorized"}',
    });
  });
});
