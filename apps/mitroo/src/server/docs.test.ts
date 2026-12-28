import { readFile } from "node:fs/promises";
import { expect, it } from "vite-plus/test";
import { renderReference, withReference } from "./docs";

it("keeps the tool reference in step with the server", async () => {
  const page = await readFile(
    new URL("../../../../docs/tools.md", import.meta.url),
    "utf8",
  );

  expect(
    withReference(page, await renderReference()),
    "docs/tools.md is out of date; run pnpm --filter mitroo readme",
  ).toBe(page);
});
