// Copies GEMI's register into a database file, or a Turso database by its
// libsql:// address: `pnpm --filter mitroo gemi:copy <database> [pages]`. Without a number of pages
// the first copy goes on to the end, about a day, and later runs read a
// seventh of the register. Run it again if it stops: it goes on from there.
// Prints counts only, since the records name people.

import { SourceHttpError } from "@mitroo/sources/http";
import { copyGemi, readProgress } from "../src/server/copy-gemi";
import { createSchema, openDatabaseFile } from "../src/server/gemi-db";
import { createSources } from "../src/server/sources";
import { openTurso } from "../src/server/turso";

/** A seventh of the register, and a little to spare. */
const NIGHT = 1_260;

const [target, pages] = process.argv.slice(2);
const key = process.env.GEMI_API_KEY;
if (!target) throw new Error("Name the database.");
if (!key) throw new Error("Set GEMI_API_KEY.");

try {
  const db = /^(libsql|https?):/.test(target)
    ? openTurso(target, process.env.TURSO_AUTH_TOKEN)
    : openDatabaseFile(target);
  await createSchema(db);
  const { completeAt } = await readProgress(db);
  const { liveGemi } = createSources({ gemiApiKey: key });
  let page = 0;
  let changes = 0;
  let indexed = 0;
  const { next, total } = await copyGemi({
    db,
    gemi: liveGemi!,
    pages: pages
      ? Number(pages)
      : completeAt === null
        ? Number.POSITIVE_INFINITY
        : NIGHT,
    onIndexed(upTo) {
      if (indexed++ % 200 === 0) console.log(`Indexed up to GEMI ${upTo}`);
    },
    onPage(progress, changed, skipped) {
      changes += changed;
      if (skipped) console.log(`${skipped} records could not be read`);
      if (page++ % 30 === 0) {
        console.log(
          `${new Date().toISOString()} ${progress.next} of ${progress.total} read, ${changes} changes`,
        );
      }
    },
  });
  console.log(
    next
      ? `Stopped at ${next} of ${total}, ${changes} changes`
      : `Read to the end, ${total} records, ${changes} changes`,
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
