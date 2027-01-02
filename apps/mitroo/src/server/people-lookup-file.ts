// Gets the files the nightly job publishes, the people lookup and the surname
// list: each downloaded when first needed, kept in the cache folder, and
// checked for a newer one once a day.

import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { SourceHttpError, type FetchLike } from "@mitroo/sources/http";
import { decodeLookup, LOOKUP_ASSET, type LookupHeader } from "./people-lookup";
import { decodeSurnames, SURNAMES_ASSET, type SurnameList } from "./surnames";

export const RELEASE_URL =
  "https://github.com/potmlabs/mitroo/releases/download/people-lookup";
const FRESH_MS = 24 * 60 * 60_000;
/** After a failed download, the copy at hand serves this long. */
const RETRY_MS = 5 * 60_000;
/** With a copy at hand, a search waits only this long for a newer one. */
const NEWER_WAIT_MS = 10_000;
const DOWNLOAD_TIMEOUT_MS = 60_000;

/** The file, however old; rejects only when there is no copy at all. */
type Load<T> = () => Promise<T>;
/** What a search for a person needs: this file, or a copy of GEMI. */
export interface CandidateLookup {
  header: Pick<LookupHeader, "startedAt" | "completeAsOf">;
  /** GEMI numbers of companies that may name the person, newest first. */
  candidates(name: string): number[] | Promise<number[]>;
}
export type LoadLookup = Load<CandidateLookup>;
export type LoadSurnames = Load<SurnameList>;

export interface LoaderOptions {
  /** Null keeps it in memory only. */
  dir: string | null;
  fetch?: FetchLike;
  now?: () => number;
}

export const createLookupLoader = (options: LoaderOptions): LoadLookup =>
  createLoader(LOOKUP_ASSET, decodeLookup, options);

export const createSurnamesLoader = (options: LoaderOptions): LoadSurnames =>
  createLoader(SURNAMES_ASSET, decodeSurnames, options);

function createLoader<T>(
  asset: string,
  decode: (bytes: Uint8Array) => T,
  {
    dir,
    fetch = (url, init) => globalThis.fetch(url, init),
    now = Date.now,
  }: LoaderOptions,
): Load<T> {
  const url = `${RELEASE_URL}/${asset}`;
  const file = dir && join(dir, asset);
  let held: { value: T; since: number } | null = null;
  let failedAt = Number.NEGATIVE_INFINITY;
  let download: Promise<T> | null = null;

  async function fromDisk() {
    if (!file) return null;
    try {
      const [bytes, { mtimeMs }] = await Promise.all([
        readFile(file),
        stat(file),
      ]);
      return { value: decode(bytes), since: mtimeMs };
    } catch {
      // Missing, damaged or of another format: download it again.
      return null;
    }
  }

  async function fromNetwork(): Promise<T> {
    const response = await fetch(url, {
      signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS),
    });
    if (!response.ok) {
      await response.body?.cancel();
      throw new SourceHttpError("GitHub", response.status, url, "");
    }
    const bytes = new Uint8Array(await response.arrayBuffer());
    const value = decode(bytes);
    held = { value, since: now() };
    if (dir && file) await save(dir, file, bytes).catch(() => {});
    return value;
  }

  return async () => {
    held ??= await fromDisk();
    if (held && now() - held.since < FRESH_MS) return held.value;
    if (held && now() - failedAt < RETRY_MS) return held.value;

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

    const { value } = held;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const waited = new Promise<T>((resolve) => {
      timer = setTimeout(() => resolve(value), NEWER_WAIT_MS);
    });
    return Promise.race([download.catch(() => value), waited]).finally(() =>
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
