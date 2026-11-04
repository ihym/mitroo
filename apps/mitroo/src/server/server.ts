// The MCP server: tools that answer in text for the model and, through MCP
// Apps, a widget that renders the same answer for the person in the chat.

import {
  getUiCapability,
  RESOURCE_MIME_TYPE,
  registerAppResource,
  registerAppTool,
} from "@modelcontextprotocol/ext-apps/server";
import {
  acceptedContent,
  CLIENT_CAPABILITIES_META_KEY,
  inputRequired,
  McpServer,
  type CallToolResult,
  type ClientCapabilities,
  type InputRequiredResult,
  type ServerContext,
} from "@modelcontextprotocol/server";
import { normalizeAfm } from "@mitroo/sources/afm";
import { z } from "zod";
import type { CompanyOverview } from "../shared/overview";
import type { CompanySearch } from "../shared/search";
import { WIDGET_URI } from "../shared/widget";
import {
  createOverviewCache,
  FIRST_YEAR,
  loadCompanyOverview,
  OVERVIEW_REGISTERS,
  overviewPeriod,
  summarizeOverview,
  type OverviewCache,
} from "./overview";
import { trackLookup } from "./cache";
import { describeSearch, findCompanies } from "./search";
import type { Sources } from "./sources";

const INSTRUCTIONS = `mitroo answers questions about Greek companies from public registers: GEMI (the business register), KIMDIS (public contracts) and Diavgeia (decisions and payments of public bodies).
- Call company_overview with the company's tax ID (ΑΦΜ) when you have it, otherwise with its name. When several companies match a name, the person is asked to pick one, or you get the list and should ask them.
- Call find_company to list candidates by name without loading an overview.
- Payment totals count only finalised payments (Diavgeia type Β.2.2) and only this company's share. Other decision types repeat the same money as it moves from award to payment, so never add them together.
- People named in GEMI are personal data. Answer questions about a company's management, but do not compile information about a person across companies.`;

/** The inputRequests key for picking one company among several matches. */
const CHOICE = "company";
const choiceSchema = z.object({ afm: z.string() });

export interface ServerOptions {
  sources: Sources;
  /** The built widget, a single self-contained HTML file. */
  widgetHtml: () => Promise<string>;
  /** Shared across requests so repeat lookups spare the registers. */
  cache?: OverviewCache;
  today?: () => Date;
}

export function createMitrooServer(options: ServerOptions): McpServer {
  const { sources, widgetHtml } = options;
  const today = options.today ?? (() => new Date());
  const cache = options.cache ?? createOverviewCache();
  const server = new McpServer(
    { name: "mitroo", version: "0.1.0" },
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

  registerAppTool(
    server,
    "company_overview",
    {
      title: "Company overview",
      description:
        "Look up a Greek company by tax ID (ΑΦΜ) or name: its GEMI registration, the public contracts it signed (KIMDIS) and the public payments it received (Diavgeia). Covers the last 12 months unless a year is given.",
      inputSchema: z.object({
        afm: z
          .string()
          .optional()
          .describe("The company's nine-digit Greek tax ID (ΑΦΜ), if known."),
        name: z
          .string()
          .min(3)
          .optional()
          .describe("Part of the company's name, when the tax ID is unknown."),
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
      if (
        year !== undefined &&
        (year < FIRST_YEAR || year > now.getUTCFullYear())
      ) {
        return failure(
          `The year must be between ${FIRST_YEAR} and ${now.getUTCFullYear()}.`,
        );
      }
      const scoped = sources.withSignal(ctx.mcpReq.signal);

      let afm: string | null;
      if (afmInput !== undefined) {
        afm = normalizeAfm(afmInput);
        if (!afm) {
          return failure(`"${afmInput}" is not a valid Greek tax ID (ΑΦΜ).`);
        }
      } else if (name !== undefined) {
        const resolved = await resolveName(server, scoped, name, ctx);
        if ("ask" in resolved) return resolved.ask;
        if ("result" in resolved) return forHost(server, ctx, resolved.result);
        afm = resolved.afm;
      } else {
        return failure("Give the company's tax ID (afm) or its name.");
      }

      const period = overviewPeriod(year, now);
      const key = `${afm}:${period.from}:${period.to}`;
      let overview = refresh ? undefined : cache.get(key);
      if (!overview) {
        const { result, asOf } = await trackLookup(refresh, () =>
          loadCompanyOverview(
            scoped,
            afm,
            period,
            progress(ctx, OVERVIEW_REGISTERS.length),
          ),
        );
        overview = { ...result, asOf: asOf.toISOString() };
        if (isComplete(overview)) cache.set(key, overview);
      }
      return forHost(server, ctx, {
        content: [{ type: "text", text: summarizeOverview(overview) }],
        structuredContent: { ...overview },
      });
    },
  );

  registerAppTool(
    server,
    "find_company",
    {
      title: "Find a company",
      description:
        "Find Greek companies by name and return their tax IDs (ΑΦΜ), to pass to company_overview. Searches the GEMI register when a key is configured, otherwise the contractors named in public contracts.",
      inputSchema: z.object({
        name: z.string().min(3).describe("Part of the company's name."),
      }),
      annotations: { readOnlyHint: true, openWorldHint: true },
      _meta: { ui: { resourceUri: WIDGET_URI } },
    },
    async ({ name }, ctx): Promise<CallToolResult> =>
      forHost(
        server,
        ctx,
        searchResult(
          await findCompanies(sources.withSignal(ctx.mcpReq.signal), name),
        ),
      ),
  );

  server.registerPrompt(
    "due_diligence",
    {
      title: "Due diligence note",
      description:
        "A short note on a Greek company's registration, public contracts and public payments.",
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
            text: `Write a short due diligence note on the Greek company "${company}". Call company_overview with it (as afm if it is a tax ID, otherwise as name) and cover: registration and status, public contracts (the largest and the main contracting authorities), public payments (the main payers), and anything unusual such as cancelled contracts. State the period covered and which registers each fact comes from.`,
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

/**
 * Turns a name into one tax ID. Several matches are put to the person as an
 * elicitation when the client can ask; otherwise, or when they decline, the
 * list goes back so the model or the widget can ask instead.
 */
async function resolveName(
  server: McpServer,
  sources: Sources,
  name: string,
  ctx: ServerContext,
): Promise<
  { afm: string } | { ask: InputRequiredResult } | { result: CallToolResult }
> {
  const search = await findCompanies(sources, name);
  const [only, ...others] = search.matches;
  if (only && !others.length) return { afm: only.afm };
  if (!only) return { result: searchResult(search) };

  // The answer comes from the client, so accept only one of the matches.
  const picked = acceptedContent(
    ctx.mcpReq.inputResponses,
    CHOICE,
    choiceSchema,
  );
  const match = search.matches.find(
    (candidate) => picked && candidate.afm === normalizeAfm(picked.afm),
  );
  if (match) return { afm: match.afm };

  const answered = ctx.mcpReq.inputResponses?.[CHOICE] !== undefined;
  if (!answered && canElicit(server, ctx)) {
    return {
      ask: inputRequired({
        inputRequests: {
          [CHOICE]: inputRequired.elicit({
            message: `Several companies match "${name}". Which one do you mean?`,
            requestedSchema: {
              type: "object",
              properties: {
                afm: {
                  type: "string",
                  title: "Company",
                  oneOf: search.matches.map((candidate) => ({
                    const: candidate.afm,
                    title: `${candidate.name} (ΑΦΜ ${candidate.afm})`,
                  })),
                },
              },
              required: ["afm"],
            },
          }),
        },
      }),
    };
  }
  return {
    result: searchResult(
      search,
      answered
        ? "The person did not pick a company."
        : "Several companies match. Ask the person which one they mean, then call company_overview with its afm.",
    ),
  };
}

/**
 * What the client declared it supports: on every request for 2026-07-28
 * clients, once at the start of the connection for older ones. A stateless
 * HTTP server never sees the latter, so it can be unknown.
 */
function clientCapabilities(
  server: McpServer,
  ctx: ServerContext,
): ClientCapabilities | undefined {
  const envelope = ctx.mcpReq.envelope as Record<string, unknown> | undefined;
  return (
    (envelope?.[CLIENT_CAPABILITIES_META_KEY] as
      ClientCapabilities | undefined) ?? server.server.getClientCapabilities()
  );
}

function canElicit(server: McpServer, ctx: ServerContext): boolean {
  return clientCapabilities(server, ctx)?.elicitation !== undefined;
}

/**
 * Drops the widget's data for a host known not to render widgets, which may
 * otherwise hand that JSON to the model; the text carries the answer. An
 * unknown host keeps it, since most hosts that reach us statelessly render
 * widgets.
 */
function forHost(
  server: McpServer,
  ctx: ServerContext,
  result: CallToolResult,
): CallToolResult {
  const capabilities = clientCapabilities(server, ctx);
  if (!capabilities || getUiCapability(capabilities)) return result;
  return { content: result.content, isError: result.isError };
}

/**
 * Reports one step of `total` per call when the client asked for progress,
 * so it can show the lookup advancing instead of a silent wait.
 */
function progress(
  ctx: ServerContext,
  total: number,
): ((step: string) => void) | undefined {
  const progressToken = ctx.mcpReq._meta?.progressToken;
  if (progressToken === undefined) return undefined;
  let done = 0;
  return (step) => {
    done++;
    void ctx.mcpReq
      .notify({
        method: "notifications/progress",
        params: {
          progressToken,
          progress: done,
          total,
          message: `${step} read`,
        },
      })
      .catch(() => {});
  };
}

/** Only answers from every register are worth reusing. */
function isComplete(overview: CompanyOverview): boolean {
  return (
    overview.register.status !== "error" &&
    overview.contracts.status === "ok" &&
    overview.payments.status === "ok"
  );
}

function searchResult(search: CompanySearch, note?: string): CallToolResult {
  const text = describeSearch(search);
  return {
    content: [{ type: "text", text: note ? `${note}\n${text}` : text }],
    structuredContent: { ...search },
  };
}

function failure(text: string): CallToolResult {
  return { content: [{ type: "text", text }], isError: true };
}
