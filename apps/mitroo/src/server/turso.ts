// The copy of GEMI in a Turso database, over HTTP, for the hosted mitroo and
// the job that updates it. The package people install does not include this.

import { createClient } from "@libsql/client/web";
import type { Database } from "./gemi-db";

export function openTurso(url: string, authToken?: string): Database {
  const client = createClient({ url, authToken });
  return {
    async read(sql, args = []) {
      return (await client.execute({ sql, args })).rows;
    },
    async write(statements) {
      await client.batch(
        statements.map(({ sql, args = [] }) => ({ sql, args })),
        "write",
      );
    },
  };
}
