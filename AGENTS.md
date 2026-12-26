# mitroo

mitroo serves Greek company data from public registers through an MCP server
and its chat widget (`apps/mitroo`); the register clients are in
`packages/sources`. `pnpm verify` runs every check, and each failure says what
to do. These rules are the ones no check can catch:

- People (directors, shareholders, sole traders) are personal data even when a
  register publishes them. Never log them, follow one across companies or
  bodies, or offer them as a bulk export.
- Never copy data, text or design from a commercial competitor.
- A tool's text is all the model sees; `structuredContent` reaches only the
  widget. A figure from a partial read says so, and a register that failed
  never reads as "none".
- Push rewritten history only with `--force-with-lease`.
