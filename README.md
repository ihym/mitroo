# mitroo

Greek company data from public registers: the GEMI business register, KIMDIS
public contracts, and Diavgeia public payments, served through a web app, an
HTTP API, and an MCP server. Read [AGENTS.md](AGENTS.md) for the engineering
rules.

| Path                                 | Purpose                                                                          |
| ------------------------------------ | -------------------------------------------------------------------------------- |
| [apps/mitroo](apps/mitroo)           | TanStack Start application with shadcn/ui                                        |
| [packages/sources](packages/sources) | Typed GEMI, KIMDIS and Diavgeia clients ([context](packages/sources/context.md)) |

## Working in the repository

Install dependencies from the root with `pnpm install --frozen-lockfile`, then
run the app with `cd apps/mitroo && pnpm dev`.

From the root:

- `pnpm lint` and `pnpm format:check` check every package.
- `pnpm typecheck`, `pnpm test` and `pnpm build` run each package's task
  through Turborepo. Add `--filter @mitroo/sources` to limit a run to one
  package.
- `pnpm verify` runs all of them.
