# Contributing

Bug reports and pull requests are welcome. For a new register or tool, open an
issue first, so we can agree on it before you write it.

## Before you share anything

People in the registers are personal data. Never put a real person's name, tax
ID or email in an issue, a test or a screenshot; describe the case, or use
invented data as the [fixtures](packages/sources/src/fixtures/README.md) do.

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
| `pnpm --filter mitroo readme`    | Regenerates the tool reference in README |
