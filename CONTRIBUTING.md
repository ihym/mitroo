# Contributing

Bug reports and pull requests are welcome. For a new register or tool, open an
issue first, so we can agree on it before you write it.

## Before you share anything

People in the registers are personal data. Never put a real person's name, tax
ID or email in an issue, a test or a screenshot; describe the case, or use
invented data as the [fixtures](packages/sources/src/fixtures/README.md) do.

## Running from source

You need pnpm and Node.js 22.18, 24.11 or 26, or a later release of one of
these.

```bash
git clone https://github.com/ihym/mitroo.git && cd mitroo
pnpm install --frozen-lockfile && pnpm --filter mitroo build
```

Then point your client at the checkout, with absolute paths. In Claude Code:

```bash
claude mcp add mitroo -- node /path/to/mitroo/apps/mitroo/node_modules/tsx/dist/cli.mjs /path/to/mitroo/apps/mitroo/src/server/main.ts --stdio
```

Clients with a settings file take `node` as the command and the rest as its
arguments; if yours cannot find `node`, give its full path. Put your GEMI key in
a `.env` file at the repository root, as `GEMI_API_KEY=your-key`.
`pnpm --filter mitroo start` serves `http://127.0.0.1:3001/mcp` instead.

## Making a change

1. Install with `pnpm install --frozen-lockfile`.
2. Read [CODING_STANDARDS.md](CODING_STANDARDS.md) if you change what a tool or
   the widget says or shows.
3. Run `pnpm changeset` to describe the change for the people who use mitroo.
4. Run `pnpm verify`, which runs the rules, lint, types, tests and build that
   CI does.

## Useful commands

| Command                          | What it does                             |
| -------------------------------- | ---------------------------------------- |
| `pnpm --filter mitroo preview`   | Opens a local test host for the widget   |
| `pnpm --filter mitroo storybook` | Shows every widget view and state        |
| `pnpm --filter mitroo fake-gemi` | Stands in for GEMI while you have no key |
| `pnpm --filter mitroo readme`    | Regenerates docs/tools.md                |

## The people lookup

`find_person` depends on a file that `.github/workflows/people-lookup.yml`
publishes every night as the release `people-lookup`. It holds codes and GEMI
numbers, never names. A second file there lists surnames alone, only those that
at least five people in five companies share, to suggest one for a typo; each
night adds the ones from its part of the register. Keep every other name out of
the workflow's logs and artifacts, since anyone can read them. The workflow
needs the secret `GEMI_API_KEY`, and one run by hand with "whole" ticked, about
8 hours, before the nights take over.
