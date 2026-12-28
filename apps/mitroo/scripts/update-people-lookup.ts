// Reads the next part of GEMI's register into the people lookup:
// `pnpm --filter mitroo people:update <folder> [pages]`. The folder keeps the
// published file, or while the first reading is under way, an encrypted one:
// until most companies are in, too few names share a code to hide behind.
// Prints counts only; see src/server/people-register.ts.

import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
  scryptSync,
} from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { SourceHttpError } from "@mitroo/sources/http";
import {
  decodeLookup,
  encodeLookup,
  LOOKUP_ASSET,
} from "../src/server/people-lookup";
import { readPart } from "../src/server/people-register";
import { createSources } from "../src/server/sources";

/** A seventh of the register, about 70 minutes, and a little to spare. */
const PAGES = 420;

const [folder, pages = String(PAGES)] = process.argv.slice(2);
const key = process.env.GEMI_API_KEY;
if (!folder) throw new Error("Name the folder that keeps the lookup.");
if (!key) throw new Error("Set GEMI_API_KEY.");

const finished = join(folder, LOOKUP_ASSET);
const unfinished = join(folder, "unfinished.enc");

try {
  mkdirSync(folder, { recursive: true });
  const file = existsSync(finished)
    ? readFileSync(finished)
    : existsSync(unfinished)
      ? decrypt(readFileSync(unfinished))
      : null;
  const last = file && decodeLookup(file);
  const { gemi } = createSources({ gemiApiKey: key });
  let page = 0;
  const { header, entries } = await readPart({
    gemi: gemi!,
    last: last && { header: last.header, entries: last.entries() },
    pages: Number(pages),
    onPage(read, total) {
      if (page++ % 30 === 0) console.log(`${read} of ${total} companies read`);
    },
  });
  const bytes = encodeLookup(header, entries);
  if (header.completeAsOf) {
    writeFileSync(finished, bytes);
    rmSync(unfinished, { force: true });
  } else {
    writeFileSync(unfinished, encrypt(bytes));
  }
  console.log(
    `${entries.codes.length} entries, ${(bytes.length / 1e6).toFixed(1)} MB; ` +
      (header.completeAsOf ? "ready to publish" : "first reading not finished"),
  );
} catch (error) {
  // Never the error itself: it could quote a record, and so a name.
  console.error(
    error instanceof SourceHttpError
      ? `GEMI answered HTTP ${error.status}`
      : error instanceof Error && error.constructor === Error
        ? error.message
        : `Failed: ${error instanceof Error ? error.name : "unknown error"}`,
  );
  process.exitCode = 1;
}

function encrypt(bytes: Buffer): Buffer {
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", scryptSync(key!, salt, 32), iv);
  const body = Buffer.concat([cipher.update(bytes), cipher.final()]);
  return Buffer.concat([salt, iv, cipher.getAuthTag(), body]);
}

function decrypt(bytes: Buffer): Buffer {
  const decipher = createDecipheriv(
    "aes-256-gcm",
    scryptSync(key!, bytes.subarray(0, 16), 32),
    bytes.subarray(16, 28),
  );
  decipher.setAuthTag(bytes.subarray(28, 44));
  return Buffer.concat([decipher.update(bytes.subarray(44)), decipher.final()]);
}
