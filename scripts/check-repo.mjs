// Repository rules no linter covers, run by `pnpm check` and `pnpm verify`.
// Each rule's message says why it exists and how to satisfy it, so nobody
// has to have read a document first.

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { inStep, readEntry } from "./server-json.mjs";

/** Addresses of offices, not people; example domains are always fine. */
const EMAILS = new Set(["support@uhc.gr", "noreply@anthropic.com"]);

/** Whether nine digits carry a Greek tax ID's check digit. */
function validAfm(digits) {
  if (digits === "000000000") return false;
  let sum = 0;
  for (let i = 0; i < 8; i++) sum += Number(digits[i]) * 2 ** (8 - i);
  return (sum % 11) % 10 === Number(digits[8]);
}

const isTest = (path) =>
  /\.test\.tsx?$|\/(stories|fixtures|preview)\/|\/fake-[^/]+$/.test(path);
const isText = (path) =>
  /\.(ts|tsx|js|mjs|json|md|html|css|ya?ml)$/.test(path) &&
  path !== "pnpm-lock.yaml";

/** Natural persons' details, which are personal data even in a register. */
export function personalData(path, text) {
  const problems = [];
  for (const [afm] of text.matchAll(/(?<![\w.])\d{9}(?![\w.]*\d)/g)) {
    // Legal entities get 09…, 8… and 9…; the rest belong to people.
    if (validAfm(afm) && !/^(09|8|9)/.test(afm)) {
      problems.push(
        `${path}: ${afm} is a valid tax ID in the range of natural persons. ` +
          "Personal data never goes in the repository; use one whose check digit is wrong.",
      );
    }
  }
  for (const [email] of text.matchAll(/[\w.%+-]+@(?:[\w-]+\.)+[a-z]{2,}/gi)) {
    if (!/@example\./.test(email) && !EMAILS.has(email)) {
      problems.push(
        `${path}: ${email} may be a person's address. Use one at example.com.`,
      );
    }
  }
  for (const [, name] of text.matchAll(/"?personName"?:\s*"([^"]*)"/g)) {
    if (name.trim() && !name.startsWith("ΔΟΚΙΜΑΣΤΙΚ")) {
      problems.push(
        `${path}: personName "${name}" may be a real person. Start it with ΔΟΚΙΜΑΣΤΙΚΟ, which marks a placeholder.`,
      );
    }
  }
  return problems;
}

/** Whether a changed file ends up in what people install. */
export function ships(path) {
  return /^(apps\/mitroo|packages\/sources)\/src\//.test(path) && !isTest(path);
}

/** Changed code that ships needs a release note. */
export function missingChangeset(changed) {
  const shipped = changed.filter(({ path }) => ships(path));
  const noted = changed.some(
    ({ path, added }) => added && /^\.changeset\/(?!README).+\.md$/.test(path),
  );
  if (!shipped.length || noted) return [];
  return [
    `${shipped[0].path}${shipped.length > 1 ? ` and ${shipped.length - 1} more` : ""} changed without a changeset. ` +
      'Add .changeset/<name>.md naming "@potmlabs/mitroo" (pnpm changeset), written for the people who run it, ' +
      "or an empty one (pnpm changeset --empty) if they would notice nothing.",
  ];
}

function git(...args) {
  return execFileSync("git", args, { encoding: "utf8" }).trim();
}

function lines(text) {
  return text ? text.split("\n") : [];
}

/** The MCP Registry refuses an entry that names another package or version. */
export function staleEntry({ server, manifest }) {
  return isDeepStrictEqual(server, inStep(server, manifest))
    ? []
    : [
        "server.json does not match apps/mitroo/package.json. Run node scripts/server-json.mjs.",
      ];
}

function branchProblems() {
  let base;
  try {
    base = git("merge-base", "origin/main", "HEAD");
  } catch {
    // Failing open in CI would switch this rule off without a word.
    if (process.env.CI) {
      return ["origin/main is missing; check out with fetch-depth: 0."];
    }
    return [];
  }
  const changed = [
    ...lines(git("diff", "--no-renames", "--name-status", base)).map((line) => {
      const [status, path] = line.split("\t");
      return { path, added: status === "A" };
    }),
    ...lines(git("ls-files", "--others", "--exclude-standard")).map((path) => ({
      path,
      added: true,
    })),
  ];
  return missingChangeset(changed);
}

function main() {
  process.chdir(git("rev-parse", "--show-toplevel"));
  const files = [
    ...lines(git("ls-files")),
    ...lines(git("ls-files", "--others", "--exclude-standard")),
  ].filter((path) => isText(path) && existsSync(path));
  const problems = files.flatMap((path) =>
    personalData(path, readFileSync(path, "utf8")),
  );
  problems.push(...staleEntry(readEntry()), ...branchProblems());
  for (const problem of problems) console.error(`✗ ${problem}`);
  if (problems.length) process.exitCode = 1;
  else console.log(`✓ ${files.length} files follow the repository's rules`);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) main();
