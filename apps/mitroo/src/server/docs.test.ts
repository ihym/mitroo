import { readFile } from "node:fs/promises";
import { expect, it } from "vite-plus/test";
import { renderReference, withReference } from "./docs";

it("keeps the README's tool reference in step with the server", async () => {
  const readme = await readFile(
    new URL("../../../../README.md", import.meta.url),
    "utf8",
  );

  expect(
    withReference(readme, await renderReference()),
    "The README is out of date; run pnpm --filter mitroo readme",
  ).toBe(readme);
});
