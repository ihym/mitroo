// Copies the README and the licence into the package before it is packed.
// The README's picture is linked by its path, which GitHub shows even while
// the repository is private; npm needs the full address.

import { copyFileSync, readFileSync, writeFileSync } from "node:fs";

const root = new URL("../../../", import.meta.url);
const app = new URL("../", import.meta.url);

copyFileSync(new URL("LICENSE", root), new URL("LICENSE", app));
writeFileSync(
  new URL("README.md", app),
  readFileSync(new URL("README.md", root), "utf8").replaceAll(
    "](.github/",
    "](https://raw.githubusercontent.com/potmlabs/mitroo/main/.github/",
  ),
);
