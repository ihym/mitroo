import { describe, expect, it, vi } from "vite-plus/test";
import {
  countInUpstash,
  createRateLimit,
  PER_DAY,
  PER_MINUTE,
} from "./rate-limit";

const limit = { name: "calls", limit: 2, period: PER_MINUTE };

/** Upstash's REST API, counting in memory. */
function upstash() {
  const counts = new Map<string, number>();
  const answer = vi.fn(async (_url: unknown, init?: RequestInit) => {
    const commands = JSON.parse(String(init?.body)) as [string, string][];
    return Response.json(
      commands.map(([command, key]) => {
        if (command !== "INCR") return { result: 1 };
        counts.set(key, (counts.get(key) ?? 0) + 1);
        return { result: counts.get(key) };
      }),
    );
  });
  const shared = countInUpstash({
    url: "https://redis.example",
    token: "test",
    fetch: answer as typeof fetch,
  });
  return { answer, shared };
}

/** Whether each of this many calls in a row may go on. */
async function calls(
  mayCall: (caller: string) => Promise<boolean>,
  count: number,
  caller = "a",
) {
  const allowed: boolean[] = [];
  for (let i = 0; i < count; i++) allowed.push(await mayCall(caller));
  return allowed;
}

describe("the rate limit", () => {
  it("limits each caller on their own, until the minute is over", async () => {
    let now = 0;
    const mayCall = createRateLimit({ ...limit, now: () => now });
    expect(await calls(mayCall, 3)).toEqual([true, true, false]);
    expect(await mayCall("b")).toBe(true);
    now = 60_000;
    expect(await mayCall("a")).toBe(true);
  });

  it("holds across instances", async () => {
    const { answer, shared } = upstash();
    const one = createRateLimit({ ...limit, shared, now: () => 0 });
    const two = createRateLimit({ ...limit, shared, now: () => 0 });
    expect(await calls(one, 1)).toEqual([true]);
    expect(await calls(two, 5)).toEqual([true, false, false, false, false]);
    // Once refused, a caller is refused here without asking again.
    expect(answer).toHaveBeenCalledTimes(3);
  });

  it("goes by its own count when Upstash refuses or fails", async () => {
    for (const answer of [
      async () => Response.json({ error: "max requests" }, { status: 400 }),
      async () => Response.json([{ error: "max requests" }, {}]),
      async () => {
        throw new Error("unreachable");
      },
    ]) {
      const fetch = vi.fn(answer);
      const shared = countInUpstash({
        url: "https://redis.example",
        token: "test",
        fetch: fetch as unknown as typeof globalThis.fetch,
      });
      const mayCall = createRateLimit({ ...limit, shared, now: () => 0 });
      expect(await calls(mayCall, 3)).toEqual([true, true, false]);
      expect(fetch).toHaveBeenCalledTimes(1);
    }
  });

  it("starts a new day at midnight in Greece, in winter and in summer", async () => {
    for (const midnight of ["2026-12-30T22:00:00Z", "2026-06-30T21:00:00Z"]) {
      let now = Date.parse(midnight) - 1;
      const mayCall = createRateLimit({
        ...limit,
        period: PER_DAY,
        now: () => now,
      });
      expect(await calls(mayCall, 3)).toEqual([true, true, false]);
      now += 1;
      expect(await mayCall("a")).toBe(true);
    }
  });

  it("asks Upstash again a minute after it failed", async () => {
    const { answer, shared } = upstash();
    answer.mockRejectedValueOnce(new Error("unreachable"));
    let now = 0;
    const mayCall = createRateLimit({
      ...limit,
      period: PER_DAY,
      shared,
      now: () => now,
    });
    await mayCall("a");
    await mayCall("b");
    expect(answer).toHaveBeenCalledTimes(1);
    now = 60_000;
    await mayCall("a");
    expect(answer).toHaveBeenCalledTimes(2);
  });
});
