# Public data sources

Typed clients for the public registers mitroo reads. Each client takes its
own options (base URL, key, `fetch`) and holds no state, so the application
decides how often to call it and where to store the results. Responses are
validated with Zod; fields the sources do not document are optional.

All of them go through [http.ts](src/http.ts), which retries 429 and 5xx
responses with backoff and honours `Retry-After`, and also retries dropped
connections and timeouts (KIMDIS drops some under load) but never a caller's
cancellation. Callers still pace their
own requests: retries absorb a throttle, they do not replace a rate limit.
The `list…` helpers read pages one after another for the same reason, and
stop at a page cap rather than reading a whole history.

Tax IDs (ΑΦΜ) carry a check digit; [afm.ts](src/afm.ts) validates one and
restores the leading zeros the registers expect, so callers can reject a typo
before spending a request on it.

## GEMI

- The business register's OpenData API needs an `api_key` header from a
  registered request at https://opendata.businessportal.gr/register. The
  published test key `api-docs-key` is rejected with 401 on every endpoint.
- A key may make 8 requests a minute, counted in fixed one-minute windows
  and reported on every answer in `RateLimit-Limit`, `RateLimit-Remaining`
  and `RateLimit-Reset` (seconds left in the window); past that GEMI answers 429. A higher limit is asked for at support@uhc.gr, stating the use, the
  volume and the period.
- Real answers differ from the spec (checked 19 November 2026): `arGemi`
  arrives as a string, though `branch` lists numbers; capital records carry
  `capitalStock`, `currency` ("Euro"), `ecsokefalaiikes` and `eggiitikes`,
  and stock records `amount`, `nominalPrice` and `stockType`; a board
  member's `dtTo` is the end of the term, often years ahead; `percentage` is
  "-" for none; a missing street number is "0". Records also carry `phone`
  and `fax`, which the spec leaves out.
- A company among a company's people has its name in `businessName` and
  three spaces in `personName` (checked 27 November 2026), so the client
  reads a blank name as none. It comes without a tax ID, and a partner's
  `percentage` is often empty, even for a sole partner; the "Εταίροι"
  category marks partners more reliably. An ΑΕ lists its board, not its
  shareholders.
- Search needs at least one filter, returns at most 200 results per page, and
  has no "changed since" filter. Keeping a copy current therefore means
  re-reading companies; the sync design has to account for that.
- The `name` filter is fuzzy (ΣΚΡΟΥΤΖ also finds Σ.ΚΡΟΜΜΥΔΑΣ and SKPOWER)
  and results come in GEMI number order, with branches as records of their
  own under the company's tax ID, so callers rank the matches themselves.
- Tax IDs are matched as nine-digit strings, so leading zeros are restored.
- `/companies/{arGemi}/documents` lists assembly decisions and one-stop-shop
  publications. A decision's `assemblyDecisionUrl` is the API's own
  `downloadFile`, which answered without the key and without RateLimit
  headers.
- Financial statements are filed as decisions whose subject approves or
  publishes them (`GEMI_STATEMENT_SUBJECTS`), and their file usually holds
  the statements. Its first page, which GEMI adds, states the financial
  year; the year before the approving meeting matched it in all 21 filings
  checked. Of 26 active companies founded before 2021 (12 ΑΕ, 8 ΙΚΕ, 6 ΕΠΕ;
  checked 19 November 2026), the latest filing was text with labelled
  figures for 16, text with garbled table labels for 1 (a large group's
  report), scans or tables as images for 4, the decision alone for 2, and 3
  had filed nothing. No ΕΠΕ's was readable. Files run from 0.1 to 34 MB.
- Do not crawl the public site (publicity.businessportal.gr) instead: it uses
  reCAPTCHA and answers back-to-back downloads with 429.

## KIMDIS

- The procurement register's API needs no key. Searches are `POST` requests
  with a JSON body, filter contractors by `vatNumber`, and return a fixed 50
  results per page.
- A search with no matches answers 404 with a "No … found" message; the client
  turns that into an empty page and still throws on any other 404.
- Results come newest submission first, and `dateFrom`/`dateTo` filter them
  by submission date. `contractorName` accepts at most 30 characters.
- A range longer than about six months, or none at all, silently comes back
  cut to its most recent part: all of 2026 returned 158 contracts for a
  contractor with 198 in January–June alone, and twelve months without dates
  only reached back to mid-May (checked 4 November 2026). The client refuses
  ranges over `KIMDIS_MAX_RANGE_DAYS`; search quarter by quarter. A name
  search without dates therefore only sees recent contracts.
- Contract and notice search are wrapped, and any act can be read by its
  ΑΔΑΜ (`getAct`, which picks the path from the id: REQ, PROC, AWRD, SYMV,
  PAY). `getChain` reads `adamChain`, the acts linked to one procurement; it
  answers 500 for some acts, so it retries once only.
- Amendments, extensions, option activations and corrected filings are
  filed as contracts of their own, linked to the act they change by
  `prevReferenceNo` (and back by `nextRefNo`). Most restate the whole
  contract's value; an option activation carries the added amount. Of 50
  contracts in one quarter for a large contractor, 20 were amendments and
  held 290 of its 300 million euros (checked 19 November 2026). Some option
  activations are filed without the link.
- A contract lists every contractor in `contractingMembersDataList` but has
  one value for all of them; KIMDIS gives no shares.
- Notice deadlines (`finalDateFrom`/`finalDateTo`) must be written
  "YYYY-MM-DD HH:mm"; anything else is a 400. Title search ignores case and
  accents and matches a phrase, so a stem (καθαρισμ) finds the most.

## Diavgeia

- The transparency portal's API needs no key. The plain `afm` search parameter
  is silently ignored; search by a company with the advanced query
  `receiverAFM:"<tax ID>"`. Quote the nine digits: a bare tax ID starting
  with 0 is refused as a syntax error (HTTP 400), and one without its leading
  zeros matches nothing (checked 19 November 2026).
- Without an `issueDate` range, Diavgeia searches only the last six months.
  It also silently cuts any longer range to end 180 days after its start
  (1 January ran to 30 June, 1 July to 28 December; checked 3 November 2026).
  The client compares the query Diavgeia echoes back and throws when it was
  cut; read history window by window with `diavgeiaDateWindows`.
- A decision's extra fields depend on its type. Diavgeia calls beneficiaries
  "sponsors"; read them with `diavgeiaBeneficiaries`. Their names are spelled
  inconsistently across bodies, so match by tax ID, never by name.
- The paying body is in the `org` extra field (`diavgeiaPayer`); it can be a
  special account or unit rather than the issuing organization.
- Search by body with `organizationUid:"…"` and by type with
  `decisionTypeUid:"Β.2.2"` (`diavgeiaOrganizationMatch` checks both values
  rather than escaping them). `/organizations.json?status=active` lists
  every active body with its tax ID (2.5 MB, about 17 s).
- Amounts sit in a different field per type: payments and expense approvals
  in `sponsor[].expenseAmount`, commitments in `amountWithKae[]`, awards and
  contracts in `awardAmount` or `contractAmount` against the contractors in
  `person[]` (checked 4 November 2026). `diavgeiaReceiverShare` reads them.
- Decision types are codes such as `Β.2.2`, with Greek capital letters;
  `listDecisionTypes` returns their labels.

## ΑΑΔΕ's list of debtors

- ΑΑΔΕ publishes legal entities whose base debt to the State, or to e-ΕΦΚΑ,
  is over 150.000 € and overdue for more than a year (ν. 3943/2011, art. 9).
  Debts under a payment arrangement are left out. There is no API: the list
  is one HTML page of 7 MB, linked from `AADE_DEBTORS_PAGE` at an address
  that changes with each publication (checked 22 December 2026: 18.761
  entities, figures of 24 June 2025, published 30 June 2025).
- Individuals are on a list of their own beside it (`ofeilfp…`). Never read
  it: they are personal data, whatever the size of the debt.
- ΑΑΔΕ's terms of use allow reuse when the information is reproduced
  faithfully and ΑΑΔΕ is always named as the source, and forbid selling or
  altering it. So amounts are shown in full, never rounded, and anything
  sold with mitroo needs ΑΑΔΕ's permission for this list first.
- A "-" is "none published", not zero: a company listed for one creditor may
  owe the other less than the limit. The client gives null.
- Parsing throws on anything unexpected (headings, a short row, an odd
  amount, no closing tag). A skipped row would read as "not on the list",
  and a moved column as a debt to the wrong creditor.
- The page's `<meta>` claims ISO-8859-7; it is UTF-8, as the header says.
- Its violators' lists (fuel, alcohol, ν. 4177/2013) are not read: only the
  last gives tax IDs, and a match by name could accuse the wrong company.
  e-ΕΦΚΑ and the Labour Inspectorate publish no named list of violations
  (checked 22 December 2026).
