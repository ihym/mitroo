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

- A tool gets a widget only when the person will browse its result: more
  rows than the model should restate, something to switch or page, or a
  row to open. Tools whose result the model works with (`find_company`, and
  reading documents or following a procurement chain) stay text only, so a
  multi-step answer does not stack widgets in the chat.
- Tools with a widget point at the one `ui://mitroo/widget.html` resource,
  which picks its view from `structuredContent.view`: `company` for
  `company_overview`, `search` when its name matched several companies and
  nobody could pick (each match opens an overview with a way back),
  `compare` for `compare_companies` (columns open an overview the same
  way), `body` for `public_body` (receivers open an overview),
  `ownership` for `company_ownership` (its companies open an overview), and
  `tenders` for `open_tenders`.
  Shared pieces (empty states, paging, the data-age line) live in
  `src/widget/parts.tsx`.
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
- Asking the person differs by era (`resolveName` in `server.ts`):
  - 2026-07-28 clients get `inputRequired(...)` as the result, answer, and
    call again, so nothing stays open while the person thinks.
  - 2025 clients on stdio get a real `elicitInput` request while the tool
    call stays open. Clients give up on a silent call after their own
    timeout (a 200 ms test timeout failed a 600 ms answer), so the server
    sends a progress heartbeat every 5 s while waiting. That only helps
    clients that asked for progress and reset their timeout on it; the rest
    still depend on their timeout being longer than the person's answer.
    The SDK's own shim for `inputRequired` cannot send heartbeats, which is
    why this path calls `elicitInput` itself.
  - Stateless 2025 HTTP cannot ask at all, so `canElicit` is false there and
    the tool hands the choice back as text and a widget list.
  - Declined, cancelled, timed out or unanswerable (a headless client)
    always ends in the same list, never a hung call or an error. Claude Code
    in `-p` mode declines without showing the form (checked 4 November 2026),
    so the text says only that no choice came back and that the model should
    ask; "the person did not pick" led it to tell people a picker had closed.
- Elicitation answers are untrusted: a picked tax ID must be one of the
  matches offered. Never ask for secrets, such as the GEMI key, in a form.
- Each tool call's abort signal reaches every register request
  (`Sources.withSignal`), so a cancelled call stops fetching.
- At most 4 requests are in flight to one register at a time, across every
  running tool (`limitPerHost` in `sources.ts`); comparing four companies
  otherwise fires dozens at KIMDIS at once, and some came back refused.
- GEMI's quota of 8 requests a minute is paced from its RateLimit headers
  (`paceByQuota`): once a window is used up, requests wait for the next one
  instead of being refused. Both limits sit under the response cache, so
  cached answers never wait, and each attempt's 30-second timeout starts
  only once it is sent. An answer without the headers, such as a file
  download, gives its place back. Another process using the same key shows up only in
  GEMI's counts, so a 429 can still happen; the retries wait it out.
- The server sends `instructions` on how to use the tools and offers a
  `due_diligence` prompt. Keep the payment-counting and personal-data rules
  in those instructions in step with this file.

## Company overview

- The period is the 12 months up to today, or one calendar year, read as
  calendar quarters (see Caching). Each quarter is read up to 4 pages per
  register (200 contracts, 400 decisions), three quarters at a time;
  `complete: false` and the text say when that cut a list short.
- Revoked Diavgeia decisions and cancelled or revoked KIMDIS contracts are
  listed with a badge but left out of every total.
- Each contract counts once. An act linked to an earlier one by
  `prevReferenceNo` is an amendment: listed with a badge, never counted,
  since most restate the whole value. An option activation filed without
  the link counts, which suits it, as it carries new money; one filed with
  the link is left out, and the text says so. Titles are no guide: "με
  δικαίωμα προαίρεσης" marks a new contract, and many linked amendments
  repeat the original title.
- A contract with no link whose title says it changes an earlier one
  (`titledAsAmendment`: τροποποίηση, τροπ., παράταση, υποκατάσταση,
  συμπληρωματική, Σ.Σ.Ε.) still counts, since some carry new money, but is
  marked "Amendment?" and its value given apart (`titledAmendments`; 8 of
  OTE's 244 contracts, 28,9 million euros). Greek word edges are matched
  with letter lookarounds: JavaScript's `\b` knows only Latin letters.
- A contract signed with other contractors counts as a contract, but its
  value goes to `jointValueWithoutVat`, apart from what the company signed
  alone, since KIMDIS gives one value for all of them (as Diavgeia's shared
  awards show no amount). Comparisons use the value signed alone.
- "Paid" counts only finalised payments (Diavgeia type Β.2.2). A commitment
  (Β.1.3) or an expense approval (Β.2.1) usually precedes the same payment, so
  adding them up would count the money twice; they are listed per type
  instead.
- A Diavgeia decision can name several receivers, so amounts count only the
  entries carrying this company's tax ID (`diavgeiaReceiverShare` reads the
  field each decision type uses). An award or contract shared by several
  contractors has one total and no split, so it shows no amount.
- The name is GEMI's when the register is connected, else the spelling
  KIMDIS contracts and Diavgeia decisions use most, counted together
  (`commonest`). Authorities type it by hand, and one may attach another
  firm's name to the tax ID: with GEMI down, OTE once showed as a
  partnership named after people, taken from its first contract.
- Without `GEMI_API_KEY` the register section reports `no-key` and
  `find_company` searches KIMDIS contractors instead, which misses companies
  without a public contract in roughly the last six months (KIMDIS cuts
  undated searches; see the sources context).
- With a key, `find_company` reads a full page of GEMI's fuzzy name matches
  and ranks them itself: whole name first, then names starting with the
  query, then containing it; branches are dropped. Names compare by their
  Latin reading (`readings` in `text.ts`): Greek transliterated, Greeklish
  spellings of one sound made one, and Latin letters that look Greek read
  both ways, so "tria con" finds ΤΡΙΑ CON and "icon techniki" finds ICON
  TEXNIKH (Greek written in Latin letters). Each match shows its trading
  name, which people know firms by, and the Latin name when that is what
  matched, or the model drops it as unrelated or says GEMI lacks a name it
  showed. Similar spellings that match no reading are kept only when
  nothing does, marked as such: they bring in unrelated firms, sole traders
  under their own names among them.
- GEMI's name search gets 25 seconds; overloaded it took 52 to 56. Past
  that `find_company` searches KIMDIS contractors instead and says why,
  while the GEMI search goes on and caches its answer for the next try.
- After GEMI misses a deadline, every call for the next minute gives it 3
  seconds (`gemiWait`), enough to answer from the cache: during an outage
  each call otherwise waited the whole deadline again, and models retried
  at once. Any answer from GEMI ends the short waits.
- The model's texts carry the ids the document tools take: each listed
  contract's ΑΔΑΜ, the largest finalised payments' ΑΔΑ, and each top
  receiver's largest payment. Without them a model asked to show a payment
  or follow a contract left mitroo for the web and ran out of time. The
  instructions also say turnover and profit come from the filed statements,
  which a model otherwise denied mitroo had, and to tell the person rather
  than call again when a register fails.
- Figures from a capped read say so where they are listed ("among the
  decisions read, a lower bound"): a model ranked three large companies by
  payment counts that were each just the read limit.
- A Diavgeia payment that names no payer is paid by the body that issued
  it; its name and tax ID come from the list of bodies, read only when such
  a payment turns up, so one body is never ranked under a bare id.
- Published debts (`debts.ts`) say whether ΑΑΔΕ lists the tax ID among legal
  entities with large overdue debts, matched by tax ID only. The text and
  the widget always give the date of the figures and name ΑΑΔΕ, never call
  an unlisted company free of debts, and never call a debt a violation. The
  section ignores the period, as the list is of one day. A natural person's
  tax ID is not looked up. The sources context has the terms of reuse.
- The overview waits 20 seconds for the list, then says ΑΑΔΕ did not answer
  while the download goes on. Read, the list stays in memory for a day
  (`debtors` in `sources.ts`), `refresh` or not: it changes about once a year.
- When a register fails, the model's text says to call again in a minute
  without `refresh` (`RETRY`): failed overviews are not kept, the registers
  that answered come from the cache, and `refresh` would ask them all again,
  GEMI's 8 a minute included. The widget shows the error alone, beside its
  Refresh button.

## Caching

Two layers, both safe to lose:

- **Register responses, in SQLite** (`cache.ts`), on by default because a
  stdio server restarts with every client session. It wraps `fetch` under
  the source clients, keyed by method, URL and body, never headers, which
  carry the GEMI key. Only 200s and 404s ("none found") are stored.
- **Assembled overviews, in memory** for 10 minutes, skipped on `refresh`.

The strategy, in order of how much it saves:

1. **Stable requests.** Overviews ask each register for whole calendar
   quarters and trim to the period locally (`quarters` in `overview.ts`), so
   the same requests recur from day to day and across periods. Never build a
   request from today's date when an aligned one would do.
2. **Freshness by age** (`cachePolicy`). A quarter that ended over 30 days ago
   is settled: fresh for a day, then servable for 30 days. Anything recent is
   fresh for an hour and servable for a day. GEMI records: a day and a week.
   Code lists: 30 days and a year. ΑΑΔΕ's list of debtors: a week and 30 days,
   and the page that links to it an hour and a week. Old records do change (a
   2025 Diavgeia decision revoked, 2024 KIMDIS contracts amended in 2026,
   checked 4 November 2026), so settled data is still checked daily.
3. **Stale while revalidate.** Past "fresh" but within "servable", the cached
   answer goes back at once and one background request per key refreshes it
   for next time, without the caller's abort signal.
4. **Stale if error.** On `refresh`, a 429, a 5xx or a network failure falls
   back to the servable copy; a cancelled call stays cancelled.
5. **Visible age.** `trackLookup` records when the oldest answer a lookup used
   was fetched; overviews carry it as `asOf` and say it in the text. Code
   lists (`codeList` in `cachePolicy`) are left out: kept for a month, they
   made an overview fresh from the registers read as weeks old. So is the
   list of debtors, which states its own date.

Upkeep: rows past "servable" are deleted at startup (at most daily), bodies
beyond 250 MB are evicted least recently used, and the file is `0600` in a
`0700` folder. Bump `SCHEMA_VERSION` when the table changes; an older file is
emptied. Never log cached URLs or bodies. `cacheHints` separately tell
2026-07-28 clients they may keep tool and prompt lists for an hour.

## The company view

- A header with the name, other names, tax ID, GEMI number, municipality
  and a map link; status and legal form badges; then four key figures
  (registered, public contracts, payments received, largest payer). Under
  them, a notice with the amounts when ΑΑΔΕ lists the company as a debtor,
  and one quiet line when it does not. Tabs:
  Payments, Contracts and Register always; People, History and Branches
  once GEMI answers for the company, and Ownership when it lists a partner,
  a shareholder or a company among the people. Seven tabs can be wider
  than the chat, so the row scrolls sideways.
- Register data comes from one GEMI search plus one documents request
  (`register.ts`). Capital shows the share capital, any contributions
  outside capital or guarantee contributions, and the shares with their
  nominal value. A person is current with no end date or one still ahead,
  since a board's end date is the end of its term; former roles show on
  request. A long objects clause is folded to four lines. Filings are
  assembly decisions, newest first, then the one-stop-shop founding
  documents.
- History opens with the company's financial statements on file, from the
  filing subjects in `GEMI_STATEMENT_SUBJECTS`, each with its year: the
  one before the meeting that approved it, which held for every filing
  checked. Each downloads as a PDF (GEMI sends files as attachments, so
  none opens in place), and where the host takes messages from the
  widget (`getHostCapabilities().message`), "Read in chat" asks the model
  to read it with `read_document`. The model's text lists the latest five.
  mitroo extracts no figures itself yet; the sources context has how many
  filings could be read.
- Branches are a GEMI request each, so they load only when the Branches tab
  opens, through `company_branches`: an app-only tool
  (`visibility: ["app"]`) that hosts hide from the model. The overview's
  search by tax ID already brings some branch records (4 of OTE's 18), kept
  as `branchDetails` and shown at once; the rest load 8 at a time, a
  minute of quota each, as they arrive, and past 24 the person asks for
  more. The panel says GEMI's limit is why it is slow.
- Overviews wait for GEMI at most 40 seconds (`registerWithin`). Overloaded,
  its searches took 43 to 56 seconds and the retries left the whole view
  blank for minutes; now the other registers show and the register section
  says GEMI did not answer. The lookup is not cancelled: it finishes in the
  background and its answer reaches the cache, so asking again a minute
  later answers at once (checked with two small companies). GEMI's attempts
  may take 90 seconds (`withTimeout`), as 30 cut every one off. Waits for
  the quota or an in-flight slot still give up with the caller's
  cancellation (`Sources.withSignal` adds a signal to the caller's).
- Headline amounts in cards are compact (17,3 εκ. €, `formatEurosShort`),
  exact on hover; tables keep them exact.
- Contracts list in filing order, which the period is counted by: an
  amendment repeats its contract's older signing date. Amendments are hidden
  until asked for, unless they are all there is.
- Open tenders can set direct awards aside with one button, since they are
  most notices and may be closed to all but invited firms.
- Map links are OpenStreetMap searches (`mapUrl`), opened through the host.
- Checked against the real API on 19 November 2026. `pnpm fake-gemi`
  serves a fake GEMI in the real answers' shapes from
  `src/server/fake-gemi.ts` (one company under Skroutz's tax ID, one
  branch, placeholder people), and `GEMI_API_KEY=fake
GEMI_BASE_URL=http://127.0.0.1:4010/api/opendata/v1 pnpm start` points
  the server at it. The tests use the same fake.

## Ownership

- `company_ownership` starts from one company and follows its partner
  companies up: the company's current partners and shareholders, and for
  each that is a company, that company's own, three levels at most and 8
  lookups (a minute of GEMI's quota) per call, within the 40 seconds an
  overview waits. The company view's Ownership tab calls it when opened;
  called by the model it renders the graph on its own.
- It never starts from a person, and people end a branch: their other
  companies are never looked up, and one name in two companies is never
  merged into one node, since GEMI gives people no tax ID and a shared name
  does not make one person. This keeps to the personal-data rule in the
  server's instructions; a search by person stays out of mitroo.
- Owners are the people GEMI lists as partners or shareholders (the
  "Εταίροι" category, such a role, or a share), plus every company in any
  role. Managers alone are left to the People tab. One record lists a
  partner who also manages twice; within a company that is one owner.
- A partner company comes without a tax ID, so it is found by GEMI's name
  search and taken only when one record has the same name, legal form
  aside (`withoutLegalForm`): the partner list writes "Ε Π Ε" where the
  register has "Ε.Π.Ε", and may abbreviate a form the register spells out,
  so a miss is searched again without the form. Several such records are
  listed for the person to open and not followed; none means not in GEMI,
  as for a company abroad. A company met twice is shown once.

## Compare companies

- `compare_companies` loads 2 to 4 overviews through the same loader and
  memory cache as `company_overview`, two companies at a time, and keeps
  only the figures worth reading across. A register that fails for one
  company shows as "—" with the reason underneath, never as zero.

## Who a public body pays

- `public_body` finds the body in Diavgeia's list of active bodies (about
  5,400 and 2.5 MB, so slow the first time and then cached for a month), by
  tax ID, name or abbreviation. Names match word by word, punctuation
  aside, so "Ηρακλείου Κρήτης" finds "ΔΗΜΟΣ ΗΡΑΚΛΕΙΟΥ (ΚΡΗΤΗΣ)". An exact
  name or a single match is used at once, and the text names the other
  matches with their uids: Heraklion in Attica is exactly "ΔΗΜΟΣ
  ΗΡΑΚΛΕΙΟΥ", and most people mean Crete's. Several go to the person
  through the same picker as companies (`pickOne` in `client.ts`), and `uid`
  skips the search on later calls.
- It reads the body's finalised payments (Β.2.2) by calendar quarter, up to
  1,000 a quarter, two quarters at a time, and ranks receivers by amount.
  Large bodies make more (a municipality: about 7,000 in a year), so the
  text and widget say how many were read and that the totals cover those.
- Receivers can be sole traders, which Diavgeia publishes per payment. The
  tool ranks one body's receivers; it never follows a person across bodies.
  A receiver with no legal form or kind of organization in its name and a
  tax ID outside the legal-entity ranges (09…, 8…, 9…) is taken for a
  person (`likelyPerson`): its tax ID is left out of the text and the data,
  it is labelled an individual, and the widget does not open it as a
  company. The rule leans towards a person, since mistaking a firm for one
  only hides the firm's tax ID.
- Contracts by the body are not included yet: KIMDIS filters by its own
  organization keys, which Diavgeia's ids do not map to.

## Reading documents

- `read_document` takes a Diavgeia ΑΔΑ or a KIMDIS ΑΔΑΜ, checks it against
  the id's pattern, and builds the PDF link itself, so no URL from the
  model is ever fetched. A GEMI filing comes as the company's GEMI number
  and the filing's ΚΑΚ; its link is taken from GEMI's own filing list,
  which the overview has usually just cached.
- pdf.js (through `unpdf`) extracts the text; it loads on the first
  document, not at start. A PDF without a text layer is a scan, and the
  tool says so with the link instead of returning nothing.
- The text goes back quoted between `<<<document` and `document>>>`, with a
  line telling the model it is content, not instructions: a PDF can say
  anything. Up to 30,000 characters a call, whole pages; `fromPage`
  continues.
- Filed statements often run a row's cells together
  ("15.375,4015.207,95Κύκλος εργασιών"), so `separateAmounts` puts a space
  after an amount's two decimals when another amount or a word follows.
- Some PDFs embed fonts whose letters extract as symbols, so a row reads
  `!"#$%&'( 4.15 157.188.807`. A page with five or more symbol-only words
  (`isGarbled`) is headed with a warning to trust its numbers, not the
  labels beside them. In Skroutz's 2025 report that flagged the statement
  and note pages and nothing in three other filings.
- PDFs and their text never reach the disk cache: they are binary, and
  documents name officials (`cachePolicy` skips GEMI's `downloadFile`).
  Extracted text is kept in memory for the process, the 50 most recent
  documents. Files over 20 MB are refused; GEMI's are 0.1 to 34 MB, and the
  largest are scans.
- `find` returns only the pages containing a term, folded like names, so
  a question about one figure does not read a 58-page report whole; a trial
  question cost 1,23 dollars reading five 30,000-character parts.
- A download gets 40 seconds; GEMI's took nearly a minute while it was
  overloaded. Past that the tool says it is still downloading and the
  download goes on, so the next call (which joins it if still running)
  reads the kept text.

## Following a procurement

- `contract_chain` takes any act's ΑΔΑΜ, asks KIMDIS's `adamChain` for the
  acts linked to it (request, approved request, notice, award, contracts,
  payment orders; a trailing `*` marks an amendment), looks up each one (20
  at most) and lists them by submission date. Text only.
- KIMDIS answers 500 every time for some acts, often amendments, so the
  chain gets one retry, not four, and the tool suggests the contract or
  notice instead.

## Open tenders

- `open_tenders` reads KIMDIS notices whose offer deadline falls in the next
  days (30 by default, 90 at most, since KIMDIS cuts longer ranges). It needs
  a title word or CPV codes: an unfiltered month is thousands of notices.
- The deadline bounds are whole Athens days, so the request repeats all day
  and the cache answers it; notices already closed are dropped locally, as
  are cancelled and revoked ones.
- Deadlines arrive as Athens wall-clock time without an offset; `athensToIso`
  turns them into real instants, summer and winter.
- Regions are filtered locally: a NUTS code prefix (EL43), one of the 13
  regions by name (Κρήτη maps to EL43), or part of a prefecture or town.
  KIMDIS cannot filter by region, so when the 200-notice read limit cuts a
  search short, the text says the region came after it and suggests CPV
  codes, a longer stem or fewer days instead.
- Title words and CPV codes together must both match; the description says
  so, since a model gave both and narrowed its search by accident.
- One tender is often filed twice: its short notice (προκήρυξη) beside the
  full one (διακήρυξη), or an invitation again with its title edited, 24 of
  200 cleaning notices (checked 19 November 2026). `mergeRefiled` shows the
  same body, deadline and non-zero value once, the full notice or the newest
  first, and lists the other numbers in `alsoFiledAs`. Without a value they
  stay apart, as one body may close several calls the same day.
- Direct awards and negotiations without publication are most notices
  (115 of those 200) and may take offers only from firms the body invited;
  they are listed but marked `restricted`, so none reads as open to all.

## Running it

- Run from source, the server loads the repository's root `.env` itself, so
  a client that starts it from another directory still finds `GEMI_API_KEY`.
  Installed, it reads only the environment its client gives it.
- `pnpm start` serves Streamable HTTP on `127.0.0.1:3001/mcp`, stateless, with
  the SDK's localhost `Host` and `Origin` checks against DNS rebinding. It
  answers CORS only for those localhost origins, for browser test hosts.
- `pnpm start:stdio` is for desktop clients that launch the server. Nothing
  but MCP messages may reach stdout there; log with `console.error`.
- `pnpm preview` opens `preview.html`, a minimal host built on the SDK's
  `AppBridge`: it calls a tool on the running server, renders the widget,
  answers elicitations with a dialog, and shows the text the model would read.
  It negotiates the newest protocol, so it exercises the stateless flow.
  Links the widget asks to open are also shown above it, since embedded
  browsers such as the desktop app's pane open no tab for a script, only
  for the person's own click. Use
  it to check widget changes without a tunnel; `?server=` points it at
  another port.
- `src/server/main.test.ts` starts the real stdio entry point on both eras.
- The README's reference of tools and prompts is generated from what the
  server lists (`src/server/docs.ts`). After changing a tool's name,
  description or parameters, run `pnpm readme`; `docs.test.ts` fails until
  the README matches.

## Storybook

- `pnpm storybook` serves stories of every widget view on port 6006, for the
  states the live registers rarely produce: no GEMI key, empty periods,
  failing registers, long lists and names. The toolbar switches the host's
  theme (light or dark) and width (chat column or phone).
- Stories render `Screen` from `widget.tsx` with a stand-in host
  (`src/widget/stories/host.tsx`) that answers tool calls from
  `stories/fixtures.ts`, so opening a company, loading branches and
  refreshing work, and links and model-context updates show in the Actions
  panel. The preview host (`pnpm preview`) remains the check against the
  running server.
- Fixtures are invented. Tax IDs come from `fakeAfm`, which gets the check
  digit wrong, so no ID can belong to anyone; people are placeholders.
- `stories.test.tsx` renders every story in `pnpm test`, so a change that
  breaks one fails CI. A new view gets a stories file there, and the test
  finds it.

## Packaging

- The npm package ships two built files and nothing else: `dist/widget.html`
  and `dist/server/mitroo.js`, the `mitroo` command, which
  `vite.server.config.ts` bundles with `@mitroo/sources` inlined.
- `dependencies` lists only what the bundle imports at run time: the MCP SDK
  packages, zod and unpdf. Everything Vite inlines, the widget's libraries
  included, is a devDependency, so installing mitroo pulls no React.
- Packing builds first and copies the root README and LICENSE in
  (`prepack`), so a tarball never carries a stale build.
- `pnpm smoke` packs the package, installs the tarball into an empty folder
  as `npx` would, and checks the installed command: its version, its tools
  and widget over stdio, and its cache. CI runs it on every push.
- node:sqlite loads only when the cache opens, and Node 22's warning that it
  is experimental is dropped, since clients show a server's stderr to people.

## Releasing

- Changesets versions the package. A change a user would notice comes with a
  changeset: run `pnpm changeset` from the root, pick `mitroo`, and describe
  the change for the people who run it. `@mitroo/sources` is left out of
  Changesets, since mitroo bundles it; its changes ship as `mitroo` changes.
- On every push to main, `.github/workflows/release.yml` gathers pending
  changesets into a "chore: version packages" pull request that bumps the
  version and writes `CHANGELOG.md`. Merge it with rebase or squash, never a
  merge commit. GitHub runs no CI on pull requests the Actions token opens,
  so the release job runs `pnpm smoke` again before it publishes.
- Merging it publishes to npm through trusted publishing (OIDC, no token),
  from the `npm` environment, then tags the release and creates a GitHub
  release.
- mitroo is MIT-licensed and stays `private: true` until it is decided to
  publish. Changesets still versions it but never publishes or tags it.
- The version pull request needs "Allow GitHub Actions to create and approve
  pull requests" in the repository's Actions settings. To start publishing:
  remove `private`, publish the first version by hand (npm sets up trusted
  publishing in an existing package's settings), then add the trusted
  publisher on npmjs.com: repository `ihym/mitroo`, workflow `release.yml`,
  environment `npm`. Its first publish must follow within two days or npm
  drops it. Publishing works from a private repository, but npm then adds no
  provenance and the package page links to a repository visitors cannot open.
