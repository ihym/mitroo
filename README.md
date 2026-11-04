# mitroo

Greek company data from public registers: the GEMI business register, KIMDIS
public contracts, and Diavgeia public payments, served as an MCP server whose
tools also render widgets in the chat (MCP Apps). Read [AGENTS.md](AGENTS.md)
for the engineering rules.

| Path                                 | Purpose                                                                          |
| ------------------------------------ | -------------------------------------------------------------------------------- |
| [apps/mitroo](apps/mitroo)           | MCP server and its widget ([context](apps/mitroo/context.md))                    |
| [packages/sources](packages/sources) | Typed GEMI, KIMDIS and Diavgeia clients ([context](packages/sources/context.md)) |

## Working in the repository

Install dependencies from the root with `pnpm install --frozen-lockfile`.
GEMI lookups need a key from https://opendata.businessportal.gr/register in a
root `.env` file as `GEMI_API_KEY=…`; everything else works without one.

From `apps/mitroo`:

- `pnpm dev` rebuilds the widget and restarts the server on every change.
- `pnpm preview` opens a local test host that renders the widget for a tax ID.
- `pnpm build && pnpm start:stdio` is what a desktop client runs. For Claude
  Desktop, add this to its MCP settings with your own absolute paths. It
  calls `node` directly because desktop apps start with a minimal `PATH` and
  may meet a different pnpm through corepack; use the full path to `node` if
  it is not found.

  ```json
  {
    "mcpServers": {
      "mitroo": {
        "command": "node",
        "args": [
          "/path/to/mitroo/apps/mitroo/node_modules/tsx/dist/cli.mjs",
          "/path/to/mitroo/apps/mitroo/src/server/main.ts",
          "--stdio"
        ]
      }
    }
  }
  ```

From the root:

- `pnpm lint` and `pnpm format:check` check every package.
- `pnpm typecheck`, `pnpm test` and `pnpm build` run each package's task
  through Turborepo. Add `--filter @mitroo/sources` to limit a run to one
  package.
- `pnpm verify` runs all of them.
