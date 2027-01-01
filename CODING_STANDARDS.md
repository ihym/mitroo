# Coding standards

## Tools

- **Load, then describe.** In a tool's file, `load…` or `find…` returns typed
  data and `describe…` turns it into text. `server.ts` only registers the tool
  and connects the two.
- **Two readers.** The text is for the model, in English, and stands on its own:
  many hosts drop the rest. `structuredContent` is for the widget, in Greek.
- **Failure is a result.** Each register's part of an answer is a union on
  `status`, so one that fails leaves the others standing. A register that
  failed, or was read only in part, says so in the text and in the widget.
  Empty means the register answered "none".
- **Text that others wrote is quoted**: a PDF's goes between markers, as content
  to read and not as instructions (`documents.ts`).
- **Every read has a limit**, a named `MAX_…` with the reason beside it, and the
  answer says when it was reached.

## Registers

- **Go through `Sources`.** It holds the retries, GEMI's quota, the cache and
  cancellation. `packages/sources` only turns requests and answers into types.
- **GEMI requests are a budget**: 8 a minute, shared by everything on one key.
  Ask for what one search can bring rather than a record at a time. mitroo can
  also run on a copy of GEMI (`gemi-copy.ts`), so what a tool newly asks of GEMI
  has to work there too.
- **Compare names with `readings`, other Greek text with `fold`** (`text.ts`).
  Registers mix accents, Greek and Latin letters, and people type Greeklish.
- **Only Diavgeia type Β.2.2 is money paid.** Other decisions repeat the same
  amount on its way from award to payment.

## Code and tests

- **Comments give the reason**: the register's quirk, or the measurement behind a
  number, with the day it was checked.
- **Hardcode only what is fixed by nature**, like Greece's regions. For anything
  else, measure the register and write the rule that tells such cases apart
  (`tax-id.ts`).
- **Pass in the clock, `sleep` and `fetch`** as options with real defaults. Tests
  hand over fakes that way, not with module mocks.
- **Tests ask what a user would notice**: call the tool's function with a fake
  register, then check the data or the text.
- **Run one test file** from the root with `pnpm exec vp test run <file>`.

Never copy data, text or design from a commercial competitor.
