// Regenerates the tool and prompt reference in docs/tools.md.

import { readFile, writeFile } from "node:fs/promises";
import { renderReference, withReference } from "../src/server/docs";

const file = new URL("../../../docs/tools.md", import.meta.url);
const page = await readFile(file, "utf8");
await writeFile(file, withReference(page, await renderReference()));
