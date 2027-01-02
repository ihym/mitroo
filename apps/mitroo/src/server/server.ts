// The MCP server: tools that answer in text for the model and, through MCP
// Apps, a widget that renders the same answer for the person in the chat.

import {
  RESOURCE_MIME_TYPE,
  registerAppResource,
  registerAppTool,
} from "@modelcontextprotocol/ext-apps/server";
import {
  McpServer,
  type CallToolResult,
  type InputRequiredResult,
  type RegisteredTool,
  type ServerContext,
} from "@modelcontextprotocol/server";
import { SourceHttpError } from "@mitroo/sources/http";
import { normalizeAfm } from "@mitroo/sources/afm";
import { isDiavgeiaAda } from "@mitroo/sources/diavgeia";
import { isKimdisReference } from "@mitroo/sources/kimdis";
import { z } from "zod";
import type { BodyOverview, PublicBody } from "../shared/body";
import type { CompanyComparison } from "../shared/compare";
import type { CompanyGroup } from "../shared/group";
import type { LimitReached } from "../shared/limit";
import type {
  Branch,
  CompanyOverview,
  OverviewPeriod,
} from "../shared/overview";
import type { OwnershipGraph } from "../shared/ownership";
import type { CompanySearch } from "../shared/search";
import type { TenderSearch } from "../shared/tenders";
import { WIDGET_URI } from "../shared/widget";
import {
  createOverviewCache,
  FIRST_YEAR,
  loadCompanyOverview,
  overviewPeriod,
  summarizeOverview,
  type OverviewCache,
} from "./overview";
import { bodyById, describeBody, findBodies, loadBodyPayments } from "./body";
import { trackLookup } from "./cache";
import { describeChain } from "./chain";
import { describeCompanies, listCompanies } from "./companies";
import {
  describeContracts,
  findContracts,
  MAX_SEARCH_DAYS,
  PROCEDURES,
  PROCUREMENT_KINDS,
} from "./contracts";
import { forHost, pickOne, progress, type Waiting } from "./client";
import { comparedCompany, describeComparison, MAX_COMPARED } from "./compare";
import { describeLimit } from "./daily-limit";
import { decisionTypes, describeDecisions, findDecisions } from "./decisions";
import { readDocument, type DocumentId } from "./documents";
import { describeError } from "./errors";
import { describeGroup, loadGroup } from "./group";
import { describeOwnership, loadOwnership } from "./ownership";
import { createLookupLoader, createSurnamesLoader } from "./people-lookup-file";
import { describePerson, findPerson, type PeopleFiles } from "./person";
import { isoDate } from "./periods";
import { branchOf, MAX_BRANCHES } from "./register";
import { describeSearch, findCompanies } from "./search";
import { describeTenders, findOpenTenders, MAX_CLOSING_DAYS } from "./tenders";
import type { Sources } from "./sources";
import { sharedAfm } from "./tax-id";

const INSTRUCTIONS = `mitroo answers questions about Greek companies from public registers: GEMI (the business register), KIMDIS (public contracts), Diavgeia (decisions and payments of public bodies) and ΑΑΔΕ's published list of debtors.
- Call company_overview with the company's tax ID (ΑΦΜ) when you have it, otherwise with its name. When several companies match a name, the person is asked to pick one, or you get the list and should ask them.
- Call find_company to list candidates by name without loading an overview.
- Payment totals count only finalised payments (Diavgeia type Β.2.2) and only this company's share. Other decision types repeat the same money as it moves from award to payment, so never add them together. When a text says only some decisions were read, its figures are a lower bound: do not rank companies by them.
- Turnover, profit, equity and staff come from the financial statements filed with GEMI: company_overview lists them by year with their ΚΑΚ, and read_document reads one by arGemi and kak.
- Overview and public body texts give contracts' ΑΔΑΜ and payments' ΑΔΑ: read_document opens either, and contract_chain follows a contract from request to payment.
- company_overview says whether ΑΑΔΕ lists the company among legal entities with debts over 150.000 € to the State or e-ΕΦΚΑ, overdue for more than a year. When you mention it, give the amounts as they are, name ΑΑΔΕ as the source and say what day the figures are from, since the debt may have been paid or arranged since. A company that is not listed can still owe money: never say it has no debts. A listed debt is not a fine or a violation, and mitroo has no data on those.
- When a register does not answer, tell the person and suggest asking again in a minute; do not call the same tool again straight away.
- search_companies counts and lists companies by place, activity, legal form, status and founding date.
- search_contracts lists and totals a public body's or a company's awards, contracts or tenders, with the price of each item. To judge a price, compare it with the same item bought by other bodies, and open the document before calling it odd: the titles and quantities filed are often incomplete.
- search_decisions finds any other decision of a public body on Diavgeia, such as hirings, budgets or grants, also by the words inside the documents.
- company_ownership follows a company's partner companies up to the people who own them. It starts from a company.
- related_companies answers which companies a group has: it starts from one company and finds those with the same partners and managers. For a group known by a brand or a shop name, first find the ΑΦΜ of one of its companies, such as from the terms page of its website.
- find_person lists the companies that name a person. Call it for someone the person asks about, never for a list of names. People type names roughly. Before calling, write the name as a Greek register would: surname first, nominative, official first name, Greeklish and plain typos put right. "του γιωργου δοκιμαστικου" and "giorgos dokimastikos" both become "Δοκιμαστικός Γεώργιος". A woman's surname keeps its own form, and a foreign name its Latin letters. When nothing is found, the answer gives the closest names in GEMI: search the first one straight away, without asking, and say which name the results are for. Namesakes are common and GEMI gives nothing to tell them apart, so do not present the entries as one person's companies.`;

export interface ServerOptions {
  sources: Sources;
  /** The built widget, a single self-contained HTML file. */
  widgetHtml: () => Promise<string>;
  /** Shared across requests so repeat lookups spare the registers. */
  cache?: OverviewCache;
  /** What a search for a person goes by; kept in memory only by default. */
  people?: PeopleFiles;
  /** How often a 2025 client waiting for the person hears progress. */
  heartbeatMs?: number;
  /** The package version, which the server reports to clients. */
  version?: string;
  today?: () => Date;
  /** Counts a lookup, and says which limit it is over, if any. */
  countLookup?: (
    meta: Record<string, unknown> | undefined,
  ) => Promise<LimitReached | null>;
}

export function createMitrooServer(options: ServerOptions): McpServer {
  const { sources, widgetHtml } = options;
  const today = options.today ?? (() => new Date());
  const cache = options.cache ?? createOverviewCache();
  const people = options.people ?? {
    lookup: createLookupLoader({ dir: null }),
    surnames: createSurnamesLoader({ dir: null }),
  };
  const heartbeatMs = options.heartbeatMs ?? 5_000;

  /** One company's overview, from the memory cache unless refreshing. */
  async function overviewFor(
    scoped: Sources,
    afm: string,
    period: OverviewPeriod,
    refresh: boolean,
    onRead?: Parameters<typeof loadCompanyOverview>[3],
  ): Promise<CompanyOverview> {
    const key = `${afm}:${period.from}:${period.to}`;
    const cached = refresh ? undefined : cache.get(key);
    if (cached) return cached;
    const { result, asOf } = await trackLookup(refresh, () =>
      loadCompanyOverview(scoped, afm, period, onRead),
    );
    const overview = { ...result, asOf: asOf.toISOString() };
    if (isComplete(overview)) cache.set(key, overview);
    return overview;
  }

  /** A failure for a year outside what the registers cover, or null. */
  function invalidYear(year: number | undefined, now: Date) {
    if (year === undefined) return null;
    if (year >= FIRST_YEAR && year <= now.getUTCFullYear()) return null;
    return failure(
      `The year must be between ${FIRST_YEAR} and ${now.getUTCFullYear()}.`,
    );
  }
  const server = new McpServer(
    { name: "mitroo", version: options.version ?? "0.0.0" },
    {
      instructions: INSTRUCTIONS,
      // The lists and the widget are the same for everyone and change only
      // with a new release, so 2026-07-28 clients may keep them for an hour.
      cacheHints: Object.fromEntries(
        (
          [
            "tools/list",
            "prompts/list",
            "resources/list",
            "resources/read",
          ] as const
        ).map((method) => [
          method,
          { ttlMs: 60 * 60_000, cacheScope: "public" },
        ]),
      ),
    },
  );

  explainFailures(server);
  if (options.countLookup) limitLookups(server, options.countLookup);

  registerAppTool(
    server,
    "company_overview",
    {
      title: "Company overview",
      description:
        "Look up a Greek company by tax ID (ΑΦΜ) or name: its GEMI registration and the financial statements it filed (for turnover and profit, read one with read_document), the public contracts it signed (KIMDIS), the public payments it received (Diavgeia), and whether ΑΑΔΕ lists it with overdue debts over 150.000 € to the State or to e-ΕΦΚΑ (social security). Contracts and payments cover the last 12 months unless a year is given.",
      inputSchema: z.strictObject({
        afm: z
          .string()
          .optional()
          .describe("The company's nine-digit Greek tax ID (ΑΦΜ), if known."),
        name: z
          .string()
          .min(3)
          .optional()
          .describe(
            "The company's name, as much of it as is known, when the tax ID is not.",
          ),
        year: z
          .number()
          .int()
          .optional()
          .describe("A calendar year to cover instead of the last 12 months."),
        refresh: z
          .boolean()
          .optional()
          .describe(
            "Fetch everything again instead of using cached answers, when the person wants the very latest.",
          ),
      }),
      annotations: { readOnlyHint: true, openWorldHint: true },
      _meta: { ui: { resourceUri: WIDGET_URI } },
    },
    async (
      { afm: afmInput, name, year, refresh = false },
      ctx,
    ): Promise<CallToolResult | InputRequiredResult> => {
      const now = today();
      const badYear = invalidYear(year, now);
      if (badYear) return badYear;
      const scoped = sources.withSignal(ctx.mcpReq.signal);
      const report = progress(ctx);

      let afm = normalizeAfm(afmInput ?? name ?? "");
      if (afm) {
        // Given either way, a tax ID needs no search.
      } else if (afmInput !== undefined) {
        return invalidAfm(afmInput);
      } else if (name !== undefined) {
        const resolved = await resolveName(server, scoped, name, ctx, {
          report,
          heartbeatMs,
        });
        if ("ask" in resolved) return resolved.ask;
        if ("result" in resolved) return forHost(server, ctx, resolved.result);
        afm = resolved.afm;
      } else {
        return failure("Give the company's tax ID (afm) or its name.");
      }

      const overview = await overviewFor(
        scoped,
        afm,
        overviewPeriod(year, now),
        refresh,
        report && ((register) => report(`${register} read`)),
      );
      const shared = sharedAfm(overview);
      if (shared) return failure(shared);
      return forHost(server, ctx, {
        content: [{ type: "text", text: summarizeOverview(overview, refresh) }],
        structuredContent: { ...overview },
      });
    },
  );

  // A lookup step for the model, so text only: a widget here would sit in
  // the chat right above the overview the model calls next.
  server.registerTool(
    "find_company",
    {
      title: "Find a company",
      description:
        "Find Greek companies by name and return their tax IDs (ΑΦΜ), to pass to company_overview or compare_companies. Searches the GEMI register when a key is configured, otherwise the contractors named in public contracts.",
      inputSchema: z.strictObject({
        name: z
          .string()
          .min(3)
          .describe(
            "The company's name, as much of it as is known, or its tax ID (ΑΦΜ).",
          ),
      }),
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async ({ name }, ctx): Promise<CallToolResult> => ({
      content: [
        {
          type: "text",
          text: describeSearch(
            await findCompanies(sources.withSignal(ctx.mcpReq.signal), name),
          ),
        },
      ],
    }),
  );

  // A step in a longer answer, so text only, as find_company.
  server.registerTool(
    "search_companies",
    {
      title: "List companies by filters",
      description:
        "Count and list the companies in GEMI, the Greek business register, by any mix of place, main activity, legal form, status and founding date, such as the active construction companies in Chios founded since 2025. To look for a company by its name use find_company. Needs a GEMI key.",
      inputSchema: z.strictObject({
        places: z
          .array(z.string().min(2))
          .max(20)
          .optional()
          .describe(
            "Prefectures or municipalities in Greek, any of which may match: Χίος is the prefecture, Δήμος Χίου the municipality, Αττική all of Athens and Piraeus, Δήμος Αθηναίων the city. For a region give all its prefectures.",
          ),
        activities: z
          .array(z.string().regex(/^\d{2,8}$/))
          .max(20)
          .optional()
          .describe(
            "Codes of the main activity (ΚΑΔ, which start as NACE codes do), any of which may match, each with all codes under it: 41 is building construction, 56 food service, 4711 supermarkets.",
          ),
        legalForms: z
          .array(z.string())
          .max(10)
          .optional()
          .describe("ΑΕ, ΙΚΕ, ΕΠΕ, ΟΕ, ΕΕ, ΑΤΟΜΙΚΗ and so on."),
        active: z
          .boolean()
          .optional()
          .describe(
            "true for active companies only, false for those closed, dormant or being wound up; both unless given.",
          ),
        foundedFrom: z.iso
          .date()
          .optional()
          .describe("Founded from this day on."),
        foundedTo: z.iso.date().optional().describe("Founded up to this day."),
        page: z
          .number()
          .int()
          .min(1)
          .optional()
          .describe("The next part of a long list, as the answer says."),
      }),
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async ({ page = 1, ...input }, ctx): Promise<CallToolResult> => {
      if (
        !input.places?.length &&
        !input.activities?.length &&
        !input.legalForms?.length &&
        !input.foundedFrom
      ) {
        return failure(
          "Give a place, an activity, a legal form or foundedFrom: GEMI has over a million companies.",
        );
      }
      const { gemi } = sources.withSignal(ctx.mcpReq.signal);
      if (!gemi) return failure("GEMI is not connected: it needs a key.");
      try {
        const found = await listCompanies(gemi, input, page, isoDate(today()));
        return typeof found === "string"
          ? failure(found)
          : text(describeCompanies(found));
      } catch (error) {
        return failure(`GEMI did not answer: ${describeError(error)}.`);
      }
    },
  );

  // A widget, since the person browses the companies and opens them; the
  // People and Ownership tabs call it too.
  registerAppTool(
    server,
    "find_person",
    {
      title: "Find a person's name in companies",
      description:
        "Find the Greek companies whose GEMI record names a person, as director, manager, partner or sole trader, now or in the past. Namesakes cannot be told apart. Needs a GEMI key. Each company is checked in GEMI, 8 a minute, so a common name may take more than one call.",
      inputSchema: z.strictObject({
        name: z
          .string()
          .min(4)
          .describe(
            "The person's name as a Greek register writes it: surname, then official first name, both whole, in the nominative and in Greek letters. \"giorgos dokimastikos\" becomes Δοκιμαστικός Γεώργιος. Put Greeklish, nicknames and plain typos right first. Foreign names stay in Latin letters. The father's name narrows a common name down.",
          ),
      }),
      annotations: { readOnlyHint: true, openWorldHint: true },
      _meta: { ui: { resourceUri: WIDGET_URI } },
    },
    async ({ name }, ctx): Promise<CallToolResult> => {
      const search = await findPerson(
        sources.withSignal(ctx.mcpReq.signal),
        people,
        name,
        today().toISOString().slice(0, 10),
      );
      return forHost(server, ctx, {
        content: [{ type: "text", text: describePerson(search) }],
        structuredContent: { ...search },
      });
    },
  );

  // Only the widget calls this, when someone opens the Branches tab: a
  // branch's record is one more GEMI request, so it waits until wanted.
  registerAppTool(
    server,
    "company_branches",
    {
      title: "Company branches",
      description:
        "The branches of a company in the GEMI register, by the GEMI numbers its overview lists.",
      inputSchema: z.strictObject({
        arGemi: z
          .array(z.number().int().positive())
          .min(1)
          .max(MAX_BRANCHES)
          .describe("GEMI numbers of the branches, from the company overview."),
      }),
      annotations: { readOnlyHint: true, openWorldHint: true },
      _meta: { ui: { resourceUri: WIDGET_URI, visibility: ["app"] } },
    },
    async ({ arGemi }, ctx): Promise<CallToolResult> => {
      const gemi = sources.withSignal(ctx.mcpReq.signal).gemi;
      if (!gemi) return failure("GEMI is not connected.");
      const branches: Branch[] = await Promise.all(
        arGemi.map(async (number) => {
          const record = await gemi.getCompany(number).catch(() => null);
          return record
            ? branchOf(record)
            : {
                arGemi: number,
                name: null,
                address: null,
                municipality: null,
                status: null,
              };
        }),
      );
      return {
        content: [{ type: "text", text: `${branches.length} branches.` }],
        structuredContent: { branches },
      };
    },
  );

  // A widget, since the person browses the graph and opens its companies;
  // the company view's Ownership tab calls it too.
  registerAppTool(
    server,
    "company_ownership",
    {
      title: "Company ownership",
      description:
        "Who owns a Greek company, by tax ID (ΑΦΜ): its current partners and shareholders in GEMI, and for each partner that is a company, that company's own partners, up to three levels. People end a branch; find_person looks for other companies naming them. GEMI lists partners for ΙΚΕ, ΕΠΕ and partnerships; for an ΑΕ it usually lists only the board. Use find_company first if you only have a name.",
      inputSchema: z.strictObject({
        afm: z
          .string()
          .describe("The company's nine-digit Greek tax ID (ΑΦΜ)."),
        refresh: z
          .boolean()
          .optional()
          .describe("Fetch everything again instead of using cached answers."),
      }),
      annotations: { readOnlyHint: true, openWorldHint: true },
      _meta: { ui: { resourceUri: WIDGET_URI } },
    },
    async ({ afm: input, refresh = false }, ctx): Promise<CallToolResult> => {
      const afm = normalizeAfm(input);
      if (!afm) {
        return invalidAfm(input);
      }
      const scoped = sources.withSignal(ctx.mcpReq.signal);
      const { result, asOf } = await trackLookup(refresh, () =>
        loadOwnership(scoped, afm, today().toISOString().slice(0, 10)),
      );
      const graph: OwnershipGraph = {
        view: "ownership",
        afm,
        asOf: asOf.toISOString(),
        result,
      };
      return forHost(server, ctx, {
        content: [{ type: "text", text: describeOwnership(graph) }],
        structuredContent: { ...graph },
      });
    },
  );

  // A widget, since the person browses the companies and opens them; the
  // Ownership tab calls it too.
  registerAppTool(
    server,
    "related_companies",
    {
      title: "Related companies",
      description:
        "Which companies a group has: starting from one Greek company, by tax ID (ΑΦΜ), the other companies in GEMI that list the same partners, managers or partner companies, with the share each holds. GEMI does not record groups, so this is what the companies have in common. Needs a GEMI key. Each company is checked in GEMI, 8 a minute, so a large group may take more than one call.",
      inputSchema: z.strictObject({
        afm: z
          .string()
          .describe(
            "The nine-digit Greek tax ID (ΑΦΜ) of any company of the group.",
          ),
        refresh: z
          .boolean()
          .optional()
          .describe("Fetch everything again instead of using cached answers."),
      }),
      annotations: { readOnlyHint: true, openWorldHint: true },
      _meta: { ui: { resourceUri: WIDGET_URI } },
    },
    async ({ afm: input, refresh = false }, ctx): Promise<CallToolResult> => {
      const afm = normalizeAfm(input);
      if (!afm) {
        return invalidAfm(input);
      }
      const scoped = sources.withSignal(ctx.mcpReq.signal);
      const { result, asOf } = await trackLookup(refresh, () =>
        loadGroup(
          scoped,
          people.lookup,
          afm,
          today().toISOString().slice(0, 10),
        ),
      );
      const group: CompanyGroup = {
        view: "group",
        afm,
        asOf: asOf.toISOString(),
        result,
      };
      return forHost(server, ctx, {
        content: [{ type: "text", text: describeGroup(group) }],
        structuredContent: { ...group },
      });
    },
  );

  registerAppTool(
    server,
    "compare_companies",
    {
      title: "Compare companies",
      description:
        "Set 2 to 4 Greek companies side by side by tax ID (ΑΦΜ): GEMI registration, public contracts and their largest authority, finalised public payments and their largest payer. Covers the last 12 months unless a year is given. Use find_company first if you only have names.",
      inputSchema: z.strictObject({
        afms: z
          .array(z.string())
          .min(2)
          .max(MAX_COMPARED)
          .describe("The companies' nine-digit Greek tax IDs (ΑΦΜ)."),
        year: z
          .number()
          .int()
          .optional()
          .describe("A calendar year to cover instead of the last 12 months."),
        refresh: z
          .boolean()
          .optional()
          .describe("Fetch everything again instead of using cached answers."),
      }),
      annotations: { readOnlyHint: true, openWorldHint: true },
      _meta: { ui: { resourceUri: WIDGET_URI } },
    },
    async (
      { afms: inputs, year, refresh = false },
      ctx,
    ): Promise<CallToolResult> => {
      const now = today();
      const badYear = invalidYear(year, now);
      if (badYear) return badYear;
      const invalid = inputs.filter((input) => !normalizeAfm(input));
      if (invalid.length) {
        return failure(
          `Not valid Greek tax IDs (ΑΦΜ): ${invalid.map((input) => `"${input}"`).join(", ")}.`,
        );
      }
      const afms = [...new Set(inputs.map((input) => normalizeAfm(input)!))];
      if (afms.length < 2)
        return failure("Give at least two different companies.");

      const scoped = sources.withSignal(ctx.mcpReq.signal);
      const period = overviewPeriod(year, now);
      const report = progress(ctx);
      // Two at a time, to spare the registers.
      const overviews: CompanyOverview[] = [];
      for (let index = 0; index < afms.length; index += 2) {
        overviews.push(
          ...(await Promise.all(
            afms
              .slice(index, index + 2)
              .map((afm) => overviewFor(scoped, afm, period, refresh)),
          )),
        );
        report?.(`${overviews.length} of ${afms.length} companies read`);
      }
      const shared = overviews.map(sharedAfm).find(Boolean);
      if (shared) return failure(shared);
      const comparison: CompanyComparison = {
        view: "compare",
        period,
        asOf: overviews.map((overview) => overview.asOf).sort()[0]!,
        companies: overviews.map(comparedCompany),
      };
      return forHost(server, ctx, {
        content: [{ type: "text", text: describeComparison(comparison) }],
        structuredContent: { ...comparison },
      });
    },
  );

  registerAppTool(
    server,
    "public_body",
    {
      title: "Who a public body pays",
      description:
        "Who a Greek public body (ministry, municipality, hospital, university and so on) paid, from its finalised payments on Diavgeia, ranked by receiver. Find the body by name, abbreviation or tax ID (ΑΦΜ). Covers the last 12 months unless a year is given.",
      inputSchema: z.strictObject({
        body: z
          .string()
          .min(3)
          .optional()
          .describe(
            "The body's name or part of it, abbreviation, or tax ID (ΑΦΜ).",
          ),
        uid: z
          .string()
          .regex(/^\d+$/)
          .optional()
          .describe(
            "Diavgeia's id for the body, from an earlier answer, to skip the search.",
          ),
        year: z
          .number()
          .int()
          .optional()
          .describe("A calendar year to cover instead of the last 12 months."),
        refresh: z
          .boolean()
          .optional()
          .describe("Fetch again instead of using cached answers."),
      }),
      annotations: { readOnlyHint: true, openWorldHint: true },
      _meta: { ui: { resourceUri: WIDGET_URI } },
    },
    async (
      { body: query, uid, year, refresh = false },
      ctx,
    ): Promise<CallToolResult | InputRequiredResult> => {
      const now = today();
      const badYear = invalidYear(year, now);
      if (badYear) return badYear;
      const scoped = sources.withSignal(ctx.mcpReq.signal);
      const report = progress(ctx);

      const resolved = await resolveBody(server, scoped, ctx, {
        query,
        uid,
        tool: "public_body",
        waiting: { report, heartbeatMs },
      });
      if ("ask" in resolved) return resolved.ask;
      if ("result" in resolved) return resolved.result;
      const { body: found, others } = resolved;
      const period = overviewPeriod(year, now);
      const { result: payments, asOf } = await trackLookup(refresh, () =>
        loadBodyPayments(scoped, found, period, () =>
          report?.("A quarter of payments read"),
        ).then(
          (data) => ({ status: "ok" as const, ...data }),
          (error: unknown) => ({
            status: "error" as const,
            message: describeError(error),
          }),
        ),
      );
      const overview: BodyOverview = {
        view: "body",
        body: found,
        period,
        asOf: asOf.toISOString(),
        payments,
      };
      return forHost(server, ctx, {
        content: [
          {
            type: "text",
            text: `${describeBody(overview)}${alsoMatching(query, others, "public_body")}`,
          },
        ],
        structuredContent: { ...overview },
      });
    },
  );

  // A step in a longer answer, which may take several searches: text only.
  server.registerTool(
    "search_contracts",
    {
      title: "Search public contracts and awards",
      description:
        "List and total what Greek public bodies buy, from KIMDIS: award decisions, contracts or calls for tender, by any mix of public body, contractor, procedure (such as direct awards), subject, CPV code, amount and dates. Gives the sums, the contractors with the most, and each act's items with quantity and price per unit, largest first. Covers the last 12 months unless dates are given. Use it for questions such as all the direct awards of a municipality, who sells fuel to hospitals, or prices that look out of line. For tenders still accepting offers use open_tenders.",
      inputSchema: z.strictObject({
        kind: z
          .enum(PROCUREMENT_KINDS)
          .optional()
          .describe(
            "awards (the default) are decisions to buy, and small direct awards often have nothing after them; contracts are what was signed; tenders are calls for offers. The same purchase may be in all three: never add them together.",
          ),
        body: z
          .string()
          .min(3)
          .optional()
          .describe(
            "The public body that buys: its name or part of it, abbreviation, or tax ID (ΑΦΜ).",
          ),
        uid: z
          .string()
          .regex(/^\d+$/)
          .optional()
          .describe("The body's id from an earlier answer, instead of body."),
        contractor: z
          .string()
          .min(3)
          .optional()
          .describe(
            "The company that sells: its tax ID (ΑΦΜ), or part of its name in Greek. Not for tenders.",
          ),
        procedure: z
          .enum(PROCEDURES)
          .optional()
          .describe("direct_award is απευθείας ανάθεση."),
        subject: z
          .string()
          .min(3)
          .optional()
          .describe(
            "What is bought, in Greek: words that must all appear, such as καύσιμα. Other endings of a word match too; case and accents are ignored.",
          ),
        cpv: z
          .array(z.string().regex(/^\d{8}(-\d)?$/))
          .max(10)
          .optional()
          .describe(
            "CPV codes. With a body or contractor each covers the codes under it, so 09000000 is all fuel.",
          ),
        minAmount: z
          .number()
          .nonnegative()
          .optional()
          .describe("The smallest amount before VAT, in euros."),
        maxAmount: z
          .number()
          .nonnegative()
          .optional()
          .describe("The largest amount before VAT, in euros."),
        from: z.iso.date().optional().describe("Filed from this day on."),
        to: z.iso.date().optional().describe("Filed up to this day."),
        page: z
          .number()
          .int()
          .min(1)
          .optional()
          .describe("The next part of a long list, as the answer says."),
        refresh: z
          .boolean()
          .optional()
          .describe("Fetch again instead of using cached answers."),
      }),
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async (
      {
        kind = "awards",
        body: query,
        uid,
        contractor,
        from,
        to,
        page,
        refresh = false,
        ...filters
      },
      ctx,
    ): Promise<CallToolResult | InputRequiredResult> => {
      const byBody = query !== undefined || uid !== undefined;
      if (!byBody && !contractor && !filters.subject && !filters.cpv?.length) {
        return failure(
          "Give a public body, a contractor, a subject or CPV codes: KIMDIS lists some 90,000 awards a quarter.",
        );
      }
      if (contractor && kind === "tenders") {
        return failure("A call for tender has no contractor yet.");
      }
      const { minAmount = 0, maxAmount = Infinity } = filters;
      if (minAmount > maxAmount) {
        return failure("minAmount must not be above maxAmount.");
      }
      const period = searchPeriod(from, to, today());
      if (typeof period === "string") return failure(period);
      const afm = contractor ? normalizeAfm(contractor) : null;
      if (contractor && !afm && /^[\d\s]+$/.test(contractor)) {
        return invalidAfm(contractor);
      }
      const scoped = sources.withSignal(ctx.mcpReq.signal);
      const report = progress(ctx);
      const resolved = byBody
        ? await resolveBody(server, scoped, ctx, {
            query,
            uid,
            tool: "search_contracts",
            waiting: { report, heartbeatMs },
          })
        : { body: null, others: [] };
      if ("ask" in resolved) return resolved.ask;
      if ("result" in resolved) return resolved.result;
      const { result } = await trackLookup(refresh, () =>
        findContracts(
          scoped,
          {
            ...filters,
            kind,
            body: resolved.body,
            contractor: afm
              ? { afm }
              : contractor
                ? { name: contractor }
                : null,
            period,
          },
          () => report?.("A quarter of KIMDIS read"),
        ),
      );
      return text(
        `${describeContracts(result, page)}${alsoMatching(query, resolved.others, "search_contracts")}`,
      );
    },
  );

  // A step in a longer answer, which may take several searches: text only.
  server.registerTool(
    "search_decisions",
    {
      title: "Search public bodies' decisions",
      description:
        "Search every kind of decision Greek public bodies publish on Diavgeia, by any mix of public body, type, receiver, words and dates: hirings and appointments, awards, budgets, grants, circulars, payments and the rest. Can look inside the documents, not only in their subjects. Counts all that match and lists them latest first, with amounts and receivers. Covers the last 12 months unless dates are given. For awards and contracts with item prices use search_contracts; for totals of who a body paid use public_body.",
      inputSchema: z.strictObject({
        body: z
          .string()
          .min(3)
          .optional()
          .describe(
            "The public body: its name or part of it, abbreviation, or tax ID (ΑΦΜ).",
          ),
        uid: z
          .string()
          .regex(/^\d+$/)
          .optional()
          .describe("The body's id from an earlier answer, instead of body."),
        types: z
          .array(z.string())
          .max(10)
          .optional()
          .describe(
            "Diavgeia's type codes, any of which may match: Γ.3.1 job openings, Γ.3.2 lists of successful candidates, Γ.3.3 appointments, Γ.3.4 contracts, mostly employment, Γ.3.5 staff changes, Δ.1 awards, Δ.2.1 tenders, Δ.2.2 tender awards, Β.1.1 budgets, Β.1.3 commitments, Β.2.1 expense approvals, Β.2.2 payments, Β.3 annual accounts, Β.4 grants, Β.5 use of public property, Γ.2 committees, Α.2 regulations, Α.3 circulars, 2.4.6.1 planning, 2.4.7.1 other acts.",
          ),
        words: z
          .string()
          .min(3)
          .optional()
          .describe(
            "Greek words that must all appear; other endings of a word match too.",
          ),
        inText: z
          .boolean()
          .optional()
          .describe(
            'Look for the words inside the documents instead of in their subjects. Finds more, as many subjects say only "Mayor\'s decision".',
          ),
        receiver: z
          .string()
          .optional()
          .describe("The tax ID (ΑΦΜ) of the company or person that is paid."),
        from: z.iso.date().optional().describe("Issued from this day on."),
        to: z.iso.date().optional().describe("Issued up to this day."),
        page: z
          .number()
          .int()
          .min(1)
          .optional()
          .describe("The next part of a long list, as the answer says."),
        refresh: z
          .boolean()
          .optional()
          .describe("Fetch again instead of using cached answers."),
      }),
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async (
      {
        body: query,
        uid,
        types: codes = [],
        words,
        inText = false,
        receiver,
        from,
        to,
        page = 1,
        refresh = false,
      },
      ctx,
    ): Promise<CallToolResult | InputRequiredResult> => {
      const byBody = query !== undefined || uid !== undefined;
      if (!byBody && !words && !receiver && !codes.length) {
        return failure(
          "Give a public body, a type, a receiver or words to look for.",
        );
      }
      const period = searchPeriod(from, to, today());
      if (typeof period === "string") return failure(period);
      const receiverAfm = normalizeAfm(receiver ?? "") ?? undefined;
      if (receiver && !receiverAfm) {
        return invalidAfm(receiver);
      }
      const scoped = sources.withSignal(ctx.mcpReq.signal);
      const checked = codes.length
        ? await decisionTypes(scoped, codes)
        : { types: [] };
      if ("unknown" in checked) {
        return failure(
          `Diavgeia has no type ${checked.unknown.join(", ")}. Its types:\n${checked.known.join("\n")}`,
        );
      }
      const resolved = byBody
        ? await resolveBody(server, scoped, ctx, {
            query,
            uid,
            tool: "search_decisions",
            waiting: { report: progress(ctx), heartbeatMs },
          })
        : { body: null, others: [] };
      if ("ask" in resolved) return resolved.ask;
      if ("result" in resolved) return resolved.result;
      const { result } = await trackLookup(refresh, () =>
        findDecisions(
          scoped,
          {
            body: resolved.body,
            types: checked.types,
            receiverAfm,
            words,
            inText,
            period,
          },
          page,
        ),
      );
      return text(
        `${describeDecisions(result)}${alsoMatching(query, resolved.others, "search_decisions")}`,
      );
    },
  );

  registerAppTool(
    server,
    "open_tenders",
    {
      title: "Open tenders",
      description:
        "Find calls for tender from Greek public bodies (KIMDIS) that still accept offers, closing soonest first. Give a word from the title in Greek (a stem such as καθαρισμ matches the most) or CPV codes; given both, a tender must match both, which narrows the search. Optionally a region and a value range. Direct awards are marked, as they may take offers only from invited firms.",
      inputSchema: z.strictObject({
        keywords: z
          .string()
          .min(3)
          .optional()
          .describe(
            "Words from the tender title, in Greek, that must all appear. Other endings of a word match too; case and accents are ignored.",
          ),
        cpv: z
          .array(z.string().regex(/^\d{8}(-\d)?$/))
          .max(10)
          .optional()
          .describe("CPV codes, such as 90910000-9 for cleaning services."),
        region: z
          .string()
          .optional()
          .describe(
            "A region (Κρήτη), a prefecture or town (Χανιά), or a NUTS code prefix (EL43).",
          ),
        closingWithinDays: z
          .number()
          .int()
          .min(1)
          .max(MAX_CLOSING_DAYS)
          .optional()
          .describe(
            "Only tenders closing within this many days; 30 by default.",
          ),
        minValue: z
          .number()
          .nonnegative()
          .optional()
          .describe("The smallest estimated value before VAT, in euros."),
        maxValue: z
          .number()
          .nonnegative()
          .optional()
          .describe("The largest estimated value before VAT, in euros."),
        refresh: z
          .boolean()
          .optional()
          .describe("Fetch again instead of using cached answers."),
      }),
      annotations: { readOnlyHint: true, openWorldHint: true },
      _meta: { ui: { resourceUri: WIDGET_URI } },
    },
    async (
      { refresh = false, closingWithinDays = 30, ...filters },
      ctx,
    ): Promise<CallToolResult> => {
      if (!filters.keywords && !filters.cpv?.length) {
        return failure(
          "Give a word from the title or CPV codes: KIMDIS lists thousands of open tenders a month.",
        );
      }
      const { minValue = 0, maxValue = Infinity } = filters;
      if (minValue > maxValue) {
        return failure("minValue must not be above maxValue.");
      }
      const { result, asOf } = await trackLookup(refresh, () =>
        findOpenTenders(
          sources.withSignal(ctx.mcpReq.signal),
          { ...filters, closingWithinDays },
          today(),
        ),
      );
      const search: TenderSearch = { ...result, asOf: asOf.toISOString() };
      return forHost(server, ctx, {
        content: [{ type: "text", text: describeTenders(search) }],
        structuredContent: { ...search },
      });
    },
  );

  // The text is for the model to read, so no widget.
  server.registerTool(
    "read_document",
    {
      title: "Read a public document",
      description:
        "Get the text of a public document to read, quote or summarise: a Diavgeia decision by its ΑΔΑ (such as 9ΒΨΜ46ΜΠΤΜ-ΔΡΘ), a KIMDIS act by its ΑΔΑΜ (such as 26SYMV017126952 for a contract or 26PROC020113355 for a tender notice), or a GEMI filing by the company's GEMI number and the filing's ΚΑΚ, which is how to read a company's financial statements. Other tools' answers give these ids. Long documents come in parts; ask for the next with fromPage, or pass find to get only the pages about something. Pages that are scans come as pictures to read.",
      inputSchema: z.strictObject({
        ada: z.string().optional().describe("A Diavgeia decision's ΑΔΑ."),
        adam: z.string().optional().describe("A KIMDIS act's ΑΔΑΜ."),
        arGemi: z
          .number()
          .int()
          .positive()
          .optional()
          .describe("The company's GEMI number, with kak."),
        kak: z
          .string()
          .optional()
          .describe("A GEMI filing's ΚΑΚ, with arGemi."),
        find: z
          .string()
          .min(2)
          .optional()
          .describe(
            "Only the pages containing this text, such as Κύκλος εργασιών or a name; case and accents are ignored. Saves reading a long report whole. Accounts may call turnover Πωλήσεις or Έσοδα instead.",
          ),
        fromPage: z
          .number()
          .int()
          .min(1)
          .optional()
          .describe("The page to start from; 1 unless continuing."),
      }),
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async (
      { ada, adam, arGemi, kak, find, fromPage = 1 },
      ctx,
    ): Promise<CallToolResult> => {
      const id = ada?.trim().toUpperCase();
      const reference = adam?.trim().toUpperCase();
      const filing = kak?.trim();
      const document: DocumentId | null = id
        ? isDiavgeiaAda(id)
          ? { ada: id }
          : null
        : reference
          ? isKimdisReference(reference)
            ? { adam: reference }
            : null
          : arGemi && filing && /^\d+$/.test(filing)
            ? { arGemi, kak: filing }
            : null;
      if (!document) {
        return failure(
          "Give a Diavgeia ΑΔΑ (such as 9ΒΨΜ46ΜΠΤΜ-ΔΡΘ), a KIMDIS ΑΔΑΜ (such as 26SYMV017126952), or a GEMI number with a filing's ΚΑΚ.",
        );
      }
      const read = await readDocument(
        sources.withSignal(ctx.mcpReq.signal),
        document,
        { fromPage, find },
      );
      return {
        content: [
          { type: "text", text: read.text },
          ...read.pictures.map(({ jpeg }) => ({
            type: "image" as const,
            data: Buffer.from(jpeg).toString("base64"),
            mimeType: "image/jpeg",
          })),
        ],
      };
    },
  );

  // A short sequence the model can narrate, so no widget.
  server.registerTool(
    "contract_chain",
    {
      title: "Follow a procurement",
      description:
        "Follow one public procurement from start to end through KIMDIS, from any of its acts' ΑΔΑΜ: the request for funds, the tender notice, the award, the contract and its amendments, and the payment orders, in date order with amounts and contractors. Other tools' answers give these ids.",
      inputSchema: z.strictObject({
        adam: z
          .string()
          .describe(
            "The ΑΔΑΜ of any act in the procurement, such as 25SYMV017116175 for a contract.",
          ),
      }),
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async ({ adam }, ctx): Promise<CallToolResult> => {
      const reference = adam.trim().toUpperCase();
      if (!isKimdisReference(reference)) {
        return failure(
          "Give a KIMDIS ΑΔΑΜ, such as 25SYMV017116175 for a contract or 24PROC014454683 for a notice.",
        );
      }
      return text(
        await describeChain(sources.withSignal(ctx.mcpReq.signal), reference),
      );
    },
  );

  server.registerPrompt(
    "due_diligence",
    {
      title: "Due diligence note",
      description:
        "A short note on a Greek company's registration, public contracts, public payments and published debts.",
      argsSchema: z.object({
        company: z.string().describe("The company's tax ID (ΑΦΜ) or name."),
      }),
    },
    ({ company }) => ({
      messages: [
        {
          role: "user",
          content: {
            type: "text",
            text: `Write a short due diligence note on the Greek company "${company}". Call company_overview with it (as afm if it is a tax ID, otherwise as name) and cover: registration and status, who owns it (if its overview says some partners are companies, call company_ownership with its tax ID), public contracts (the largest and the main contracting authorities), public payments (the main payers), published debts to the State and e-ΕΦΚΑ (with the date of ΑΑΔΕ's figures, and without calling a company that is not listed free of debts), and anything unusual such as cancelled contracts. State the period covered and which registers each fact comes from.`,
          },
        },
      ],
    }),
  );

  registerAppResource(
    server,
    "mitroo widget",
    WIDGET_URI,
    { mimeType: RESOURCE_MIME_TYPE },
    async () => ({
      contents: [
        {
          uri: WIDGET_URI,
          mimeType: RESOURCE_MIME_TYPE,
          text: await widgetHtml(),
        },
      ],
    }),
  );

  return server;
}

/** Tells of a register that refused a request in words a person can use. */
function explainFailures(server: McpServer) {
  wrapTools(server, (_name, run) => async (args, ctx) => {
    try {
      return await run(args, ctx);
    } catch (error) {
      if (!(error instanceof SourceHttpError)) throw error;
      return failure(`${describeError(error)}. Ask again in a minute.`);
    }
  });
}

/**
 * Has every tool registered after this ask `countLookup` before it runs,
 * except the one the widget calls by itself as someone opens a tab.
 */
function limitLookups(
  server: McpServer,
  countLookup: NonNullable<ServerOptions["countLookup"]>,
) {
  wrapTools(server, (name, run) => async (args, ctx) => {
    const reached =
      name === "company_branches" ? null : await countLookup(ctx.mcpReq._meta);
    if (!reached) return run(args, ctx);
    return forHost(server, ctx, {
      ...failure(describeLimit(reached)),
      structuredContent: { ...reached },
    });
  });
}

type RunTool = (args: unknown, ctx: ServerContext) => unknown;

/** Has every tool registered from now on run through `wrap`. */
function wrapTools(
  server: McpServer,
  wrap: (name: string, run: RunTool) => RunTool,
) {
  const register = server.registerTool.bind(server) as (
    name: string,
    config: object,
    run: RunTool,
  ) => RegisteredTool;
  const wrapped: typeof register = (name, config, run) =>
    register(name, config, wrap(name, run));
  server.registerTool = wrapped as McpServer["registerTool"];
}

/**
 * Turns a name into one tax ID. Several matches go to the person to pick
 * from when the client can ask; otherwise, or when they decline, the list
 * goes back so the model or the widget can ask instead.
 */
async function resolveName(
  server: McpServer,
  sources: Sources,
  name: string,
  ctx: ServerContext,
  waiting: Waiting,
): Promise<
  { afm: string } | { ask: InputRequiredResult } | { result: CallToolResult }
> {
  const search = await findCompanies(sources, name);
  const [only, ...others] = search.matches;
  if (only && !others.length) return { afm: only.afm };
  if (!only) return { result: searchResult(search) };

  const picked = await pickOne(server, ctx, {
    field: "afm",
    label: "Company",
    question: `Several companies match "${name}". Which one do you mean?`,
    choices: search.matches.map((match) => ({
      value: match.afm,
      title: `${match.name} (ΑΦΜ ${match.afm})`,
    })),
    waiting,
  });
  if ("value" in picked) return { afm: picked.value };
  if ("ask" in picked) return { ask: picked.ask };
  return {
    result: searchResult(
      search,
      "declined" in picked
        ? // A client may decline without showing the form, so say no more.
          "No company was chosen from the form. Ask the person which one they mean, then call company_overview with its afm."
        : "Several companies match. Ask the person which one they mean, then call company_overview with its afm.",
    ),
  };
}

/**
 * Turns a body's name or id into one body. As with companies, several matches
 * go to the person to pick from, or back as a list.
 */
async function resolveBody(
  server: McpServer,
  sources: Sources,
  ctx: ServerContext,
  asked: {
    query: string | undefined;
    uid: string | undefined;
    /** The tool to call again with the uid. */
    tool: string;
    waiting: Waiting;
  },
): Promise<
  | {
      body: PublicBody;
      /** Others matching the name, when one matched it exactly. */
      others: PublicBody[];
    }
  | { ask: InputRequiredResult }
  | { result: CallToolResult }
> {
  const { query, uid, tool, waiting } = asked;
  if (uid) {
    const body = await bodyById(sources, uid);
    return body
      ? { body, others: [] }
      : { result: failure(`No public body has the Diavgeia id ${uid}.`) };
  }
  if (!query) {
    return {
      result: failure(
        "Give the body's name or tax ID (body), or its Diavgeia id (uid).",
      ),
    };
  }
  // About 2.5 MB the first time, then from the cache.
  waiting.report?.("Reading the list of public bodies");
  const { exact, matches } = await findBodies(sources, query);
  if (!matches.length) {
    return { result: text(`No public body on Diavgeia matches "${query}".`) };
  }
  // A name can be exact and still not the one meant: two municipalities are
  // named ΔΗΜΟΣ ΗΡΑΚΛΕΙΟΥ, one of them "(ΚΡΗΤΗΣ)".
  if (exact) {
    return {
      body: exact,
      others: matches.filter((match) => match.uid !== exact.uid),
    };
  }
  const picked = await pickOne(server, ctx, {
    field: "uid",
    label: "Public body",
    question: `Several public bodies match "${query}". Which one do you mean?`,
    choices: matches.map((match) => ({
      value: match.uid,
      title: match.supervisor
        ? `${match.name} (${match.supervisor})`
        : match.name,
    })),
    waiting,
  });
  if ("ask" in picked) return { ask: picked.ask };
  if ("value" in picked) {
    const body = matches.find((match) => match.uid === picked.value);
    return body
      ? { body, others: [] }
      : { result: failure("That body is not on Diavgeia.") };
  }
  return {
    result: text(
      [
        `${
          "declined" in picked
            ? "No body was chosen from the form."
            : "Several public bodies match."
        } Ask the person which one they mean, then call ${tool} with its uid.`,
        ...matches.map(
          (match) =>
            `- ${match.name}${match.afm ? `, ΑΦΜ ${match.afm}` : ""}${
              match.supervisor ? `, under ${match.supervisor}` : ""
            }: uid ${match.uid}`,
        ),
      ].join("\n"),
    ),
  };
}

function alsoMatching(
  query: string | undefined,
  others: PublicBody[],
  tool: string,
): string {
  if (!others.length) return "";
  return `\nPicked by its exact name or abbreviation; also matching "${query}": ${others
    .slice(0, 5)
    .map((other) => `${other.name} (uid ${other.uid})`)
    .join("; ")}. If one of those is meant, call ${tool} with its uid.`;
}

/** The last 12 months, unless the dates say otherwise; or what is wrong. */
function searchPeriod(
  from: string | undefined,
  to: string | undefined,
  now: Date,
): OverviewPeriod | string {
  const today = isoDate(now);
  const end = to && to < today ? to : today;
  const start = from ?? isoDate(new Date(Date.parse(end) - 364 * 86_400_000));
  if (start < `${FIRST_YEAR}-01-01`) return `Dates start in ${FIRST_YEAR}.`;
  if (start > end) return "The period must start before it ends.";
  const days = (Date.parse(end) - Date.parse(start)) / 86_400_000;
  return days > MAX_SEARCH_DAYS
    ? "One search covers three years at most: ask for a shorter period."
    : { ...overviewPeriod(undefined, now), from: start, to: end };
}

function searchResult(search: CompanySearch, note?: string): CallToolResult {
  const text = describeSearch(search);
  return {
    content: [{ type: "text", text: note ? `${note}\n${text}` : text }],
    structuredContent: { ...search },
  };
}

/** Only answers from every register are worth reusing. */
function isComplete(overview: CompanyOverview): boolean {
  return (
    overview.register.status !== "error" &&
    !(
      overview.register.status === "found" &&
      overview.register.company.filingsError
    ) &&
    overview.contracts.status === "ok" &&
    overview.payments.status === "ok" &&
    overview.debts.status !== "error"
  );
}

function text(message: string): CallToolResult {
  return { content: [{ type: "text", text: message }] };
}

function invalidAfm(input: string): CallToolResult {
  return failure(
    `"${input}" is not a valid Greek tax ID (ΑΦΜ): its check digit does not match, so no register was asked.`,
  );
}

function failure(text: string): CallToolResult {
  return { content: [{ type: "text", text }], isError: true };
}
