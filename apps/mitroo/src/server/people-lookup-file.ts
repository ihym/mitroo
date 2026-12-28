// Gets the published people lookup: downloaded on the first search for a
// person, kept in the cache folder, and checked for a newer one once a day.

import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { SourceHttpError, type FetchLike } from "@mitroo/sources/http";
import { decodeLookup, LOOKUP_ASSET, type PeopleLookup } from "./people-lookup";

const LOOKUP_URL = `https://github.com/ihym/mitroo/releases/download/people-lookup/${LOOKUP_ASSET}`;
const FRESH_MS = 24 * 60 * 60_000;
/** After a failed download, the copy at hand serves this long. */
const RETRY_MS = 5 * 60_000;
/** With a copy at hand, a search waits only this long for a newer one. */
const NEWER_WAIT_MS = 10_000;
const DOWNLOAD_TIMEOUT_MS = 60_000;

/** The lookup, however old; rejects only when there is no copy at all. */
export type LoadLookup = () => Promise<PeopleLookup>;

export function createLookupLoader({
  dir,
  fetch = (url, init) => globalThis.fetch(url, init),
  now = Date.now,
}: {
  /** Null keeps it in memory only. */
  dir: string | null;
  fetch?: FetchLike;
  now?: () => number;
}): LoadLookup {
  const file = dir && join(dir, LOOKUP_ASSET);
  let held: { lookup: PeopleLookup; since: number } | null = null;
  let failedAt = Number.NEGATIVE_INFINITY;
  let download: Promise<PeopleLookup> | null = null;

  async function fromDisk() {
    if (!file) return null;
    try {
      const [bytes, { mtimeMs }] = await Promise.all([
        readFile(file),
        stat(file),
      ]);
      return { lookup: decodeLookup(bytes), since: mtimeMs };
    } catch {
      // Missing, damaged or of another format: download it again.
      return null;
    }
  }

  async function fromNetwork(): Promise<PeopleLookup> {
    const response = await fetch(LOOKUP_URL, {
      signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS),
    });
    if (!response.ok) {
      await response.body?.cancel();
      throw new SourceHttpError("GitHub", response.status, LOOKUP_URL, "");
    }
    const bytes = new Uint8Array(await response.arrayBuffer());
    const lookup = decodeLookup(bytes);
    held = { lookup, since: now() };
    if (dir && file) await save(dir, file, bytes).catch(() => {});
    return lookup;
  }

  return async () => {
    held ??= await fromDisk();
    if (held && now() - held.since < FRESH_MS) return held.lookup;
    if (held && now() - failedAt < RETRY_MS) return held.lookup;

    // One download at a time, whoever asks; a late one serves the next call.
    download ??= fromNetwork()
      .catch((error: unknown) => {
        failedAt = now();
        throw error;
      })
      .finally(() => {
        download = null;
      });
    if (!held) return download;

    const { lookup } = held;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const waited = new Promise<PeopleLookup>((resolve) => {
      timer = setTimeout(() => resolve(lookup), NEWER_WAIT_MS);
    });
    return Promise.race([download.catch(() => lookup), waited]).finally(() =>
      clearTimeout(timer),
    );
  };
}

/** Under another name first, so another mitroo never reads half a file. */
async function save(dir: string, file: string, bytes: Uint8Array) {
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const part = `${file}.${randomUUID()}`;
  try {
    await writeFile(part, bytes, { mode: 0o600 });
    await rename(part, file);
  } catch (error) {
    await rm(part, { force: true });
    throw error;
  }
}
