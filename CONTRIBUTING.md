# Contributing

Bug reports and pull requests are welcome. For a new register or tool, open an
issue first, so we can agree on it before you write it.

## Running from source

You need pnpm and Node.js 22.18, 24.11 or 26, or a later release of one of
these.

```bash
git clone https://github.com/potmlabs/mitroo.git && cd mitroo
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
2. Read [CODING_STANDARDS.md](CODING_STANDARDS.md).
3. Run `pnpm changeset` to describe the change for the people who use mitroo.
4. Push. `pnpm verify` runs first, with the same rules, lint, types, tests and
   build as CI, and a failure stops the push.

## Useful commands

| Command                          | What it does                             |
| -------------------------------- | ---------------------------------------- |
| `pnpm --filter mitroo preview`   | Opens a local test host for the widget   |
| `pnpm --filter mitroo storybook` | Shows every widget view and state        |
| `pnpm --filter mitroo fake-gemi` | Stands in for GEMI while you have no key |
| `pnpm --filter mitroo readme`    | Regenerates docs/tools.md                |

## The files mitroo downloads

`find_person` depends on a file that `.github/workflows/people-lookup.yml`
publishes every night as the release `people-lookup`. It holds codes and GEMI
numbers, never names. A second file there lists surnames alone, only those that
at least five people in five companies share, to suggest one for a typo; each
night adds the ones from its part of the register. A third holds the companies'
names, without sole traders, since GEMI's own search misses long names when
asked for one word of them. The workflow
needs the secret `GEMI_API_KEY`, and one run by hand with "whole" ticked, about
8 hours, before the nights take over.

## The copy of GEMI

mitroo can answer from its own copy of the register in place of GEMI, so people
without a key can use it.

```bash
GEMI_API_KEY=your-key pnpm --filter mitroo gemi:copy /path/to/gemi.sqlite
```

The first copy takes about a day; if it stops, the same command goes on from
there. Run again once complete, it reads a seventh of the register and writes
what changed. `MITROO_GEMI_COPY=/path/to/gemi.sqlite` makes mitroo use it, and
until the copy is complete mitroo says so instead of answering "none". Financial
statements are not in the copy: they come from GEMI, with your key, the first
time someone opens one. The text of every document read is then saved in the
same database, up to 2 GB.

To host it, on Vercel with the copy in [Turso](https://turso.tech):

1. Load the file: `turso db import /path/to/gemi.sqlite`.
2. Set `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN` and `GEMI_API_KEY` in the Vercel
   project.
3. Add Upstash Redis to the project from Vercel's Marketplace, on its free plan,
   for the rate limits. Without it each instance counts on its own.
4. In `apps/mitroo`, run `pnpm build:hosted`, then `vercel deploy --prebuilt`.
   The build downloads ΑΑΔΕ's list of debtors, so run it where ΑΑΔΕ answers: it
   refuses GitHub and Vercel.
5. Set the variable `TURSO_DATABASE_URL` and the secret `TURSO_AUTH_TOKEN` on
   GitHub, for `.github/workflows/copy-gemi.yml` to update the copy each night.
