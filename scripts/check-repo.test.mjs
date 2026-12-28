import assert from "node:assert/strict";
import { test } from "node:test";
import {
  missingChangeset,
  personalData,
  staleEntry,
  unknownHosts,
  unpinned,
} from "./check-repo.mjs";

// Built up here, so this file does not break the rule it tests.
const PERSON_AFM = ["0000", "00012"].join("");
const EMAIL = ["someone", "gmail.com"].join("@");

test("finds natural persons' tax IDs, emails and names", () => {
  assert.equal(personalData("a.ts", `afm: "${PERSON_AFM}"`).length, 1);
  assert.equal(personalData("a.ts", EMAIL).length, 1);
  assert.equal(
    personalData("a.json", `"${"personName"}": "ΑΒΓ ΔΕΖ"`).length,
    1,
  );
});

test("leaves companies, placeholders and versions alone", () => {
  const text = `"800863970" "035370100" "143321901000" info@example.com
    changesets/action/pack@v2.1.2 "personName": "ΔΟΚΙΜΑΣΤΙΚΟ ΠΡΟΣΩΠΟ" "personName": "   "`;
  assert.deepEqual(personalData("a.ts", text), []);
});

test("asks about hosts that are not registers, tests aside", () => {
  const text = '"https://companies.example.org/x"';
  assert.equal(unknownHosts("packages/sources/src/a.ts", text).length, 1);
  assert.deepEqual(unknownHosts("packages/sources/src/a.test.ts", text), []);
});

test("wants exact versions", () => {
  const manifest = (version) =>
    JSON.stringify({ dependencies: { a: version } });
  assert.equal(unpinned("package.json", manifest("^1.0.0")).length, 1);
  assert.equal(unpinned("package.json", manifest("latest")).length, 1);
  assert.deepEqual(unpinned("package.json", manifest("1.0.0")), []);
  assert.deepEqual(unpinned("package.json", manifest("workspace:*")), []);
  assert.deepEqual(unpinned("package.json", manifest("catalog:")), []);
  const workspace = (version) =>
    `overrides:\n  vite@*: "catalog:"\ncatalog:\n  # note\n  b: 1.0.0\n  a: ${version}\n`;
  const file = "pnpm-workspace.yaml";
  assert.equal(unpinned(file, workspace("^1.0.0")).length, 1);
  assert.deepEqual(unpinned(file, workspace("npm:@x/b@1.0.0")), []);
});

test("wants a changeset with code that ships, and only then", () => {
  const code = { path: "apps/mitroo/src/server/server.ts", added: false };
  const note = { path: ".changeset/new-tool.md", added: true };
  const tests = { path: "apps/mitroo/src/server/server.test.ts", added: true };
  assert.equal(missingChangeset([code]).length, 1);
  assert.deepEqual(missingChangeset([code, note]), []);
  assert.deepEqual(missingChangeset([tests]), []);
});

test("wants server.json to name the package and version it points to", () => {
  const manifest = { name: "a", version: "1.1.0", mcpName: "io.github.b/a" };
  const entry = (version) => ({
    name: "io.github.b/a",
    version,
    packages: [{ identifier: "a", version }],
  });
  assert.deepEqual(staleEntry({ server: entry("1.1.0"), manifest }), []);
  assert.equal(staleEntry({ server: entry("1.0.0"), manifest }).length, 1);
});
