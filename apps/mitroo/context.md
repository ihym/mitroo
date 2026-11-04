# mitroo MCP server

mitroo is an MCP server whose tools answer twice: in text, which the model
reads, and as an MCP Apps widget, which hosts such as Claude and ChatGPT render
in the chat. Spec: https://modelcontextprotocol.io/extensions/apps/overview.

## Layout

- `src/server` runs in Node: the tools, the overview logic, and the stdio and
  HTTP entry point (`main.ts`).
- `src/widget` is the React widget, built by Vite into one self-contained
  `dist/widget.html`. Hosts render it in a sandboxed iframe that may load
  nothing else, so every script and style is inlined.
- `src/shared` holds the types both sides use, such as the overview the tool
  sends the widget.
- `src/preview` and `preview.html` are a local test host; see below.

## Tools and the widget

- Every tool points at the one `ui://mitroo/widget.html` resource. The widget
  picks its view from `structuredContent.view`: `company` for
  `company_overview`, `search` for `find_company`, whose results open an
  overview in place with a way back.
- `structuredContent` is for the widget only; hosts keep it out of the
  model's context. Whatever the model needs to answer goes in the text
  `content`, which is also all a host without MCP Apps shows. A host known to
  lack the MCP Apps extension gets no `structuredContent` at all, since it
  might pass that JSON to the model (`forHost` in `server.ts`).
- The widget calls tools itself (switching the period calls
  `company_overview` again), then passes the new text to
  `updateModelContext` so the model knows what the person is looking at.
- Widget code follows the host: shadcn's tokens in `src/styles.css` read the
  host's style variables (`--color-background-primary` and the rest) and fall
  back to shadcn's values, and dark mode follows `data-theme` on `<html>`.

## Protocol

- The server speaks both protocol eras from one factory: 2025 clients over
  `initialize`, and 2026-07-28 clients, which send their capabilities with
  every request. `serveStdio` and `createMcpHandler` pick the era per
  connection or request; `InMemoryTransport` only speaks 2025, so tests reach
  2026-07-28 through the HTTP handler's `fetch`.
- Ask the person with `inputRequired(...)`, never `elicitInput`: 2026-07-28
  clients answer and retry statelessly, and the SDK's shim turns it into a
  real request for 2025 clients on stdio. Stateless 2025 HTTP has no way to
  ask, so `canElicit` is false there and the tool hands the choice back as
  text and a widget list instead.
- Elicitation answers are untrusted: a picked tax ID must be one of the
  matches offered. Never ask for secrets, such as the GEMI key, in a form.
- Each tool call's abort signal reaches every register request
  (`Sources.withSignal`), so a cancelled call stops fetching.
- The server sends `instructions` on how to use the tools and offers a
  `due_diligence` prompt. Keep the payment-counting and personal-data rules
  in those instructions in step with this file.

## Company overview

- The period is the 12 months up to today, or one calendar year. Each
  register is read up to 10 pages (500 KIMDIS contracts, 1,000 Diavgeia
  decisions); `complete: false` and the text say when that cut a list short.
- "Paid" counts only finalised payments (Diavgeia type Β.2.2). A commitment
  (Β.1.3) or an expense approval (Β.2.1) usually precedes the same payment, so
  adding them up would count the money twice; they are listed per type
  instead.
- A Diavgeia decision can name several receivers, so amounts count only the
  entries carrying this company's tax ID (`diavgeiaReceiverShare` reads the
  field each decision type uses). An award or contract shared by several
  contractors has one total and no split, so it shows no amount.
- The name is GEMI's when the register is connected, else the commonest
  spelling public bodies used, since each body types it by hand.
- Without `GEMI_API_KEY` the register section reports `no-key` and
  `find_company` searches KIMDIS contractors instead, which misses companies
  that never signed a public contract.

## Running it

- The server loads the repository's root `.env` itself, so a client that
  starts it from another directory still finds `GEMI_API_KEY`.
- `pnpm start` serves Streamable HTTP on `127.0.0.1:3001/mcp`, stateless, with
  the SDK's localhost `Host` and `Origin` checks against DNS rebinding. It
  answers CORS only for those localhost origins, for browser test hosts.
- `pnpm start:stdio` is for desktop clients that launch the server. Nothing
  but MCP messages may reach stdout there; log with `console.error`.
- `pnpm preview` opens `preview.html`, a minimal host built on the SDK's
  `AppBridge`: it calls a tool on the running server, renders the widget,
  answers elicitations with a dialog, and shows the text the model would read.
  It negotiates the newest protocol, so it exercises the stateless flow. Use
  it to check widget changes without a tunnel; `?server=` points it at
  another port.
- `src/server/main.test.ts` starts the real stdio entry point on both eras.
- The README's reference of tools and prompts is generated from what the
  server lists (`src/server/docs.ts`). After changing a tool's name,
  description or parameters, run `pnpm readme`; `docs.test.ts` fails until
  the README matches.
