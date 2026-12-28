// Keeps server.json, mitroo's entry in the MCP Registry, in step with the
// package it points to. Run after `changeset version`, which bumps only
// package.json.

import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

/** The entry with the package's name and version. */
export function inStep(server, { name, version, mcpName }) {
  return {
    ...server,
    name: mcpName,
    version,
    packages: server.packages.map((entry) => ({
      ...entry,
      identifier: name,
      version,
    })),
  };
}

export function readEntry() {
  const read = (path) =>
    JSON.parse(readFileSync(new URL(`../${path}`, import.meta.url), "utf8"));
  return {
    server: read("server.json"),
    manifest: read("apps/mitroo/package.json"),
  };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { server, manifest } = readEntry();
  writeFileSync(
    new URL("../server.json", import.meta.url),
    `${JSON.stringify(inStep(server, manifest), null, 2)}\n`,
  );
}
