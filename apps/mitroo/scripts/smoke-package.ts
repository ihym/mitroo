// Installs the packed tarball into an empty folder, the way `npx mitroo`
// would, and checks the installed command starts, serves its tools and the
// widget over stdio, and opens its cache. Needs the registry for the
// dependencies. Usage: tsx scripts/smoke-package.ts <folder with the .tgz>

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { InMemoryTransport } from "@modelcontextprotocol/server";
import packageJson from "../package.json" with { type: "json" };
import { createMitrooServer } from "../src/server/server";
import { createSources } from "../src/server/sources";

const tarball = resolve(
  process.argv[2] ?? ".pack",
  `potmlabs-mitroo-${packageJson.version}.tgz`,
);
const folder = await mkdtemp(join(tmpdir(), "mitroo-smoke-"));

function check(ok: boolean, message: string) {
  if (!ok) throw new Error(message);
  console.log(`ok - ${message}`);
}

/** The tool names the server defines, listed in process. */
async function definedTools(): Promise<string[]> {
  const server = createMitrooServer({
    sources: createSources({}),
    widgetHtml: async () => "",
  });
  const [clientTransport, serverTransport] =
    InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  const client = new Client({ name: "in process", version: "0.0.0" });
  await client.connect(clientTransport);
  const { tools } = await client.listTools();
  await client.close();
  return tools.map((tool) => tool.name).sort();
}

try {
  await writeFile(join(folder, "package.json"), '{ "private": true }\n');
  execFileSync(
    "npm",
    ["install", "--no-audit", "--no-fund", "--loglevel=error", tarball],
    { cwd: folder, stdio: "inherit" },
  );
  const installed = join(folder, "node_modules", "@potmlabs", "mitroo");
  const bin = join(folder, "node_modules", ".bin", "mitroo");
  check(
    existsSync(join(installed, "README.md")) &&
      existsSync(join(installed, "LICENSE")) &&
      !existsSync(join(installed, "src")),
    "the package holds the README, the licence and the build, not the sources",
  );

  check(
    !readFileSync(join(installed, "README.md"), "utf8").includes("](.github/"),
    "the README's picture has a full address, which npm needs",
  );
  check(
    readFileSync(
      join(installed, "dist", "THIRD-PARTY-LICENSES.md"),
      "utf8",
    ).includes("## tailwindcss"),
    "the package holds the licences of what the widget bundles",
  );

  // Everything the bundle does not import is a devDependency, or whoever
  // installs mitroo downloads it for nothing.
  const bundle = await readFile(
    join(installed, "dist", "server", "mitroo.js"),
    "utf8",
  );
  const manifest = (name: string) =>
    JSON.parse(
      readFileSync(join(folder, "node_modules", name, "package.json"), "utf8"),
    ) as { peerDependencies?: Record<string, string> };
  const dependencies = Object.keys(packageJson.dependencies);
  const imported = dependencies.filter((name) =>
    new RegExp(`["']${name}(/[^"']*)?["']`).test(bundle),
  );
  const peers = new Set(
    imported.flatMap((name) =>
      Object.keys(manifest(name).peerDependencies ?? {}),
    ),
  );
  const unused = dependencies.filter(
    (name) => !imported.includes(name) && !peers.has(name),
  );
  check(
    !unused.length,
    `every dependency is needed at run time${unused.length ? `, not ${unused.join(", ")}` : ""}`,
  );

  const env = {
    PATH: process.env.PATH ?? "",
    MITROO_CACHE_DIR: join(folder, "cache"),
  };
  const run = (...args: string[]) =>
    execFileSync(bin, args, { env, encoding: "utf8" }).trim();
  check(
    run("--version") === packageJson.version,
    `mitroo --version prints ${packageJson.version}`,
  );

  const stderr: string[] = [];
  const transport = new StdioClientTransport({
    command: bin,
    args: ["--stdio"],
    env,
    stderr: "pipe",
  });
  transport.stderr?.on("data", (chunk: Buffer) => stderr.push(String(chunk)));
  const client = new Client({ name: "smoke test", version: "0.0.0" });
  await client.connect(transport);
  try {
    const { tools } = await client.listTools();
    const names = tools.map((tool) => tool.name).sort();
    check(
      JSON.stringify(names) === JSON.stringify(await definedTools()),
      `the installed server lists its ${names.length} tools`,
    );
    const { contents } = await client.readResource({
      uri: "ui://mitroo/widget.html",
    });
    const [widget] = contents as { text?: string }[];
    check(
      (widget?.text?.length ?? 0) > 100_000,
      "the installed server serves the built widget",
    );
  } finally {
    await client.close();
  }
  check(
    !stderr.join("").includes("ExperimentalWarning"),
    "the server starts without a Node warning",
  );
  check(
    run("cache", "path").startsWith(env.MITROO_CACHE_DIR) &&
      existsSync(env.MITROO_CACHE_DIR),
    "the cache opens in MITROO_CACHE_DIR",
  );
} finally {
  await rm(folder, { recursive: true, force: true });
}
