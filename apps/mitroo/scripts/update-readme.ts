// Regenerates the tool and prompt reference in the repository README.

import { readFile, writeFile } from "node:fs/promises";
import { renderReference, withReference } from "../src/server/docs";

const readmeFile = new URL("../../../README.md", import.meta.url);
const readme = await readFile(readmeFile, "utf8");
await writeFile(readmeFile, withReference(readme, await renderReference()));
