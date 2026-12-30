// The text of documents someone has read, saved beside the copy of GEMI, so
// the next person gets it at once and without a request to the register.

import { deflateRawSync, inflateRawSync } from "node:zlib";
import { bytesOf, type Database } from "./gemi-db";

/**
 * Turso's free plan blocks a database over 5 GB. The copy takes 1.4 GB, and
 * text a fifth more on disk than its own size (both measured 30 December
 * 2026), so this leaves 1 GB to spare. The oldest text goes first.
 */
const MAX_BYTES = 2 * 1024 ** 3;
/** A body can correct a decision under the same ΑΔΑ, so text is read again. */
const FRESH_MS = 30 * 24 * 60 * 60_000;

export interface DocumentTexts {
  /** Null when nothing is saved, or the database does not answer. */
  find(url: string): Promise<{ pages: string[]; fresh: boolean } | null>;
  save(url: string, pages: string[]): Promise<void>;
}

export function createDocumentTexts({
  db,
  now = Date.now,
  maxBytes = MAX_BYTES,
}: {
  db: Database;
  now?: () => number;
  maxBytes?: number;
}): DocumentTexts {
  return {
    async find(url) {
      try {
        const [row] = await db.read(
          "SELECT pages, read_at FROM document WHERE url = ?",
          [url],
        );
        if (!row) return null;
        return {
          pages: JSON.parse(
            inflateRawSync(bytesOf(row.pages)).toString(),
          ) as string[],
          fresh: now() - Number(row.read_at) < FRESH_MS,
        };
      } catch {
        // The register still has the document.
        return null;
      }
    },

    async save(url, pages) {
      const packed = deflateRawSync(JSON.stringify(pages));
      await db
        .write([
          {
            sql: `INSERT OR REPLACE INTO document (url, pages, read_at, bytes_so_far)
              VALUES (?, ?, ?,
                ? + (SELECT coalesce(max(bytes_so_far), 0) FROM document))`,
            args: [url, packed, now(), packed.length],
          },
          {
            sql: `DELETE FROM document WHERE bytes_so_far <=
              (SELECT max(bytes_so_far) FROM document) - ?`,
            args: [maxBytes],
          },
        ])
        // The text is good even if it could not be saved.
        .catch(() => {});
    },
  };
}
