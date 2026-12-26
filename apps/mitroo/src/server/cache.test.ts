import { mkdtemp, readdir, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vite-plus/test";
import {
  cacheDir,
  cachePolicy,
  clearCache,
  createResponseCache,
  trackLookup,
} from "./cache";

const HOUR = 60 * 60_000;
const DAY = 24 * HOUR;
const NOW = Date.parse("2026-11-04T12:00:00Z");

const RECENT = `https://diavgeia.gov.gr/opendata/search/advanced.json?q=${encodeURIComponent(
  'receiverAFM:"800863970" AND issueDate:[DT(2026-07-01T00:00:00) TO DT(2026-11-04T23:59:59)]',
)}`;
const KIMDIS =
  "https://cerpp.eprocurement.gov.gr/khmdhs-opendata/contract?page=0";

/** A register that answers with a counter and whatever status it is told. */
function register() {
  const calls: { url: string; init?: RequestInit }[] = [];
  let status = 200;
  let fail = false;
  return {
    calls,
    answer(next: number) {
      status = next;
    },
    goDown() {
      fail = true;
    },
    fetch: async (url: string, init?: RequestInit) => {
      if (fail) throw new TypeError("fetch failed");
      calls.push({ url, init });
      return Response.json({ call: calls.length }, { status });
    },
  };
}

function cache(now = () => NOW, maxBytes?: number) {
  return createResponseCache({ dir: ":memory:", now, maxBytes });
}

describe("createResponseCache", () => {
  it("answers a repeat request from the cache", async () => {
    const upstream = register();
    const fetch = cache().wrap(upstream.fetch);

    await fetch(RECENT);
    const again = await fetch(RECENT);

    expect(upstream.calls).toHaveLength(1);
    expect(again.headers.get("x-mitroo-cache")).toBe("hit");
    expect(await again.json()).toEqual({ call: 1 });
  });

  it("keys by method, URL and body, never by headers", async () => {
    const upstream = register();
    const fetch = cache().wrap(upstream.fetch);
    const post = (body: object, key: string) =>
      fetch(KIMDIS, {
        method: "POST",
        headers: { api_key: key },
        body: JSON.stringify(body),
      });

    await post({ vatNumber: "800863970" }, "one");
    await post({ vatNumber: "800863970" }, "another");
    await post({ vatNumber: "094019245" }, "one");

    expect(upstream.calls).toHaveLength(2);
  });

  it("serves a stale answer at once and refreshes it in the background", async () => {
    const upstream = register();
    let now = NOW;
    const responses = cache(() => now);
    const fetch = responses.wrap(upstream.fetch);

    await fetch(RECENT);
    now += HOUR + 1;
    const stale = await fetch(RECENT);
    await responses.idle();
    const refreshed = await fetch(RECENT);

    expect(stale.headers.get("x-mitroo-cache")).toBe("stale");
    expect(await stale.json()).toEqual({ call: 1 });
    expect(await refreshed.json()).toEqual({ call: 2 });
    expect(upstream.calls).toHaveLength(2);
  });

  it("waits for the register once an answer is past its stale limit", async () => {
    const upstream = register();
    let now = NOW;
    const fetch = cache(() => now).wrap(upstream.fetch);

    await fetch(RECENT);
    now += DAY + 1;
    const fresh = await fetch(RECENT);

    expect(fresh.headers.get("x-mitroo-cache")).toBeNull();
    expect(await fresh.json()).toEqual({ call: 2 });
  });

  it("skips cached answers on refresh, but falls back to them if the register is down", async () => {
    const upstream = register();
    const fetch = cache().wrap(upstream.fetch);
    await fetch(RECENT);

    const { result: refreshed } = await trackLookup(true, () => fetch(RECENT));
    upstream.answer(503);
    const { result: throttled } = await trackLookup(true, () => fetch(RECENT));
    upstream.goDown();
    const { result: offline } = await trackLookup(true, () => fetch(RECENT));

    expect(await refreshed.json()).toEqual({ call: 2 });
    expect(throttled.headers.get("x-mitroo-cache")).toBe("stale");
    expect(await offline.json()).toEqual({ call: 2 });
  });

  it("never stores failures, and keeps a cancelled call cancelled", async () => {
    const upstream = register();
    const fetch = cache().wrap(upstream.fetch);

    upstream.answer(500);
    expect((await fetch(RECENT)).status).toBe(500);
    upstream.answer(200);
    await fetch(RECENT);
    expect(upstream.calls).toHaveLength(2);

    upstream.goDown();
    const controller = new AbortController();
    controller.abort();
    await expect(
      trackLookup(true, () => fetch(RECENT, { signal: controller.signal })),
    ).rejects.toThrow();
  });

  it("reports when the oldest answer a lookup used was fetched", async () => {
    const upstream = register();
    let now = NOW;
    const fetch = cache(() => now).wrap(upstream.fetch);
    await fetch(RECENT);
    now += 10 * 60_000;

    const { asOf } = await trackLookup(false, async () => {
      await fetch(RECENT);
      await fetch(KIMDIS, { method: "POST", body: "{}" });
    });

    expect(asOf.getTime()).toBe(NOW);
  });

  it("leaves code lists out of a lookup's age", async () => {
    const upstream = register();
    let now = NOW;
    const fetch = cache(() => now).wrap(upstream.fetch);
    const types = "https://diavgeia.gov.gr/opendata/types.json";
    await fetch(types);
    now += 3 * DAY;

    const { asOf } = await trackLookup(false, async () => {
      await fetch(types);
      await fetch(RECENT);
    });

    expect(asOf.getTime()).toBe(now);
  });

  it("evicts the least recently used answers past the size cap", async () => {
    const upstream = register();
    let now = NOW;
    // Each body is 10 bytes ({"call":N}), so two fit.
    const responses = cache(() => now++, 20);
    const fetch = responses.wrap(upstream.fetch);
    const url = (n: number) => `${RECENT}&page=${n}`;

    await fetch(url(1));
    await fetch(url(2));
    await fetch(url(3));
    responses.purge();
    await fetch(url(1));

    expect(upstream.calls.map((call) => call.url)).toEqual([
      url(1),
      url(2),
      url(3),
      url(1),
    ]);
  });

  it.skipIf(process.platform === "win32")(
    "keeps the file readable by its owner only",
    async () => {
      const dir = join(await mkdtemp(join(tmpdir(), "mitroo-")), "cache");
      try {
        createResponseCache({ dir }).close();
        expect((await stat(dir)).mode & 0o777).toBe(0o700);
        const file = join(dir, "responses.sqlite");
        expect((await stat(file)).mode & 0o777).toBe(0o600);

        clearCache(dir);
        await expect(stat(file)).rejects.toThrow();
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
    },
  );
});

it("bumps the schema version whenever the tables change", async () => {
  const dir = await mkdtemp(join(tmpdir(), "mitroo-schema-"));
  try {
    createResponseCache({ dir }).close();
    const { DatabaseSync } = await import("node:sqlite");
    const [file] = (await readdir(dir)).filter((name) =>
      /db$|sqlite/.test(name),
    );
    const db = new DatabaseSync(join(dir, file!));
    const version = db.prepare("PRAGMA user_version").get();
    const tables = db
      .prepare("SELECT sql FROM sqlite_master WHERE sql IS NOT NULL")
      .all()
      .map((row) => String(row.sql).replace(/\s+/g, " "));
    db.close();
    // Changed the tables? Bump SCHEMA_VERSION too, or older files break.
    expect({ ...version, tables }).toMatchInlineSnapshot(`
      {
        "tables": [
          "CREATE TABLE responses ( key TEXT PRIMARY KEY, status INTEGER NOT NULL, body TEXT NOT NULL, content_type TEXT, size INTEGER NOT NULL, stored_at INTEGER NOT NULL, fresh_until INTEGER NOT NULL, stale_until INTEGER NOT NULL, used_at INTEGER NOT NULL )",
          "CREATE INDEX responses_used_at ON responses (used_at)",
          "CREATE TABLE meta (name TEXT PRIMARY KEY, value INTEGER NOT NULL)",
        ],
        "user_version": 2,
      }
    `);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

describe("cachePolicy", () => {
  const recent = { fresh: HOUR, stale: DAY };
  const settled = { fresh: DAY, stale: 30 * DAY };

  it("checks recent periods hourly and settled ones daily", () => {
    const closed = RECENT.replace("2026-11-04", "2025-12-31").replace(
      "2026-07-01",
      "2025-10-01",
    );
    expect(cachePolicy(RECENT, "", NOW)).toEqual(recent);
    expect(cachePolicy(closed, "", NOW)).toEqual(settled);
    expect(
      cachePolicy(KIMDIS, JSON.stringify({ dateTo: "2024-12-31" }), NOW),
    ).toEqual(settled);
    expect(
      cachePolicy(KIMDIS, JSON.stringify({ vatNumber: "1" }), NOW),
    ).toEqual(recent);
  });

  it("keeps GEMI records under a week and code lists a year, and skips the rest", () => {
    const gemi = "https://opendata-api.businessportal.gr/api/opendata/v1";
    expect(cachePolicy(`${gemi}/companies?afm=800863970`, "", NOW)).toEqual({
      fresh: DAY,
      stale: 7 * DAY,
    });
    expect(cachePolicy(`${gemi}/metadata/legalTypes`, "", NOW)).toEqual({
      fresh: 30 * DAY,
      stale: 365 * DAY,
      codeList: true,
    });
    // Filed PDFs name people and are binary; documents.ts holds them in memory.
    expect(
      cachePolicy(
        `${gemi}/downloadFile?key=assemblyDecision&elementId=1`,
        "",
        NOW,
      ),
    ).toBeNull();
    expect(
      cachePolicy(
        "https://diavgeia.gov.gr/opendata/organizations.json?status=active",
        "",
        NOW,
      ),
    ).toEqual({ fresh: 30 * DAY, stale: 365 * DAY, codeList: true });
    expect(
      cachePolicy(
        "https://cerpp.eprocurement.gov.gr/khmdhs-opendata/adamChain/25SYMV017116175",
        "",
        NOW,
      ),
    ).toEqual({ fresh: DAY, stale: 7 * DAY });
    // PDFs are binary and name officials, so they never reach the disk cache.
    expect(
      cachePolicy("https://diavgeia.gov.gr/doc/9ΒΨΜ46ΜΠΤΜ-ΔΡΘ", "", NOW),
    ).toBeNull();
    expect(cachePolicy("https://example.com/", "", NOW)).toBeNull();
  });

  it("checks ΑΑΔΕ's page hourly for a new list, and keeps the list itself", () => {
    const aade = "https://www.aade.gr";
    expect(cachePolicy(`${aade}/exypiretisi-enimerosi/x`, "", NOW)).toEqual({
      fresh: HOUR,
      stale: 7 * DAY,
      codeList: true,
    });
    expect(
      cachePolicy(`${aade}/dl_assets/dos/ofeilnp2025_2.html`, "", NOW),
    ).toEqual({ fresh: 7 * DAY, stale: 30 * DAY, codeList: true });
  });
});

describe("cacheDir", () => {
  it("follows the settings and the platform", () => {
    expect(cacheDir({ MITROO_CACHE: "off" })).toBeNull();
    expect(cacheDir({ MITROO_CACHE_DIR: "/tmp/m" })).toBe("/tmp/m");
    expect(cacheDir({ XDG_CACHE_HOME: "/x" }, "linux")).toBe("/x/mitroo");
    expect(cacheDir({}, "darwin")).toMatch(/Library\/Caches\/mitroo$/);
  });
});
