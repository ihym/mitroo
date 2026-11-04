// The MCP server: tools that answer in text for the model and, through MCP
// Apps, a widget that renders the same answer for the person in the chat.

import {
  RESOURCE_MIME_TYPE,
  registerAppResource,
  registerAppTool,
} from "@modelcontextprotocol/ext-apps/server";
import { McpServer, type CallToolResult } from "@modelcontextprotocol/server";
import { normalizeAfm } from "@mitroo/sources/afm";
import { z } from "zod";
import {
  FIRST_YEAR,
  loadCompanyOverview,
  overviewPeriod,
  summarizeOverview,
} from "./overview";
import type { GemiClient } from "@mitroo/sources/gemi";
import type { KimdisClient } from "@mitroo/sources/kimdis";
import type { CompanyMatch, CompanySearch } from "../shared/search";
import { WIDGET_URI } from "../shared/widget";
import type { Sources } from "./sources";

export interface ServerOptions {
  sources: Sources;
  /** The built widget, a single self-contained HTML file. */
  widgetHtml: () => Promise<string>;
  today?: () => Date;
}

export function createMitrooServer(options: ServerOptions): McpServer {
  const { sources, widgetHtml } = options;
  const today = options.today ?? (() => new Date());
  const server = new McpServer({ name: "mitroo", version: "0.1.0" });

  registerAppTool(
    server,
    "company_overview",
    {
      title: "Company overview",
      description:
        "Look up a Greek company by tax ID (ΑΦΜ): its GEMI registration, the public contracts it signed (KIMDIS) and the public payments it received (Diavgeia). Covers the last 12 months unless a year is given.",
      inputSchema: z.object({
        afm: z
          .string()
          .describe("The company's nine-digit Greek tax ID (ΑΦΜ)."),
        year: z
          .number()
          .int()
          .optional()
          .describe("A calendar year to cover instead of the last 12 months."),
      }),
      annotations: { readOnlyHint: true, openWorldHint: true },
      _meta: { ui: { resourceUri: WIDGET_URI } },
    },
    async ({ afm: input, year }): Promise<CallToolResult> => {
      const afm = normalizeAfm(input);
      if (!afm) {
        return failure(`"${input}" is not a valid Greek tax ID (ΑΦΜ).`);
      }
      const now = today();
      if (
        year !== undefined &&
        (year < FIRST_YEAR || year > now.getUTCFullYear())
      ) {
        return failure(
          `The year must be between ${FIRST_YEAR} and ${now.getUTCFullYear()}.`,
        );
      }
      const overview = await loadCompanyOverview(
        sources,
        afm,
        overviewPeriod(year, now),
      );
      return {
        content: [{ type: "text", text: summarizeOverview(overview) }],
        structuredContent: { ...overview },
      };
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
    async ({ name }): Promise<CallToolResult> => {
      const search: CompanySearch = {
        view: "search",
        query: name,
        source: sources.gemi ? "gemi" : "kimdis",
        matches: sources.gemi
          ? await findInGemi(sources.gemi, name)
          : await findInKimdis(sources.kimdis, name),
      };
      const origin = sources.gemi
        ? "GEMI register"
        : "KIMDIS contractors (GEMI search needs an API key, so companies without public contracts are missing)";
      const text = search.matches.length
        ? [
            `Matches from the ${origin}:`,
            ...search.matches.map(
              (match) =>
                `- ${match.name}, ΑΦΜ ${match.afm}${match.detail ? ` (${match.detail})` : ""}`,
            ),
          ].join("\n")
        : `No company matches "${name}" in the ${origin}.`;
      return {
        content: [{ type: "text", text }],
        structuredContent: { ...search },
      };
    },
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

async function findInGemi(
  gemi: GemiClient,
  name: string,
): Promise<CompanyMatch[]> {
  const { searchResults } = await gemi.searchCompanies({
    name,
    size: 10,
  });
  return searchResults.flatMap((company) =>
    company.afm
      ? [
          {
            name: company.coNameEl,
            afm: company.afm,
            detail:
              [company.status?.descr, company.municipality?.descr]
                .filter(Boolean)
                .join(", ") || null,
          },
        ]
      : [],
  );
}

async function findInKimdis(
  kimdis: KimdisClient,
  name: string,
): Promise<CompanyMatch[]> {
  // KIMDIS caps contractor names in searches at 30 characters.
  const page = await kimdis.searchContracts({
    contractorName: name.slice(0, 30),
  });
  const query = foldName(name);
  const found = new Map<string, CompanyMatch>();
  for (const contract of page.content) {
    // Joint contracts list every partner, so keep only the names that match.
    for (const member of contract.contractingDataDetails
      ?.contractingMembersDataList ?? []) {
      const afm = member.vatNumber && normalizeAfm(member.vatNumber);
      if (afm && member.name && foldName(member.name).includes(query)) {
        found.set(afm, { name: member.name, afm, detail: null });
      }
    }
  }
  return [...found.values()].slice(0, 10);
}

/** Upper case without accents, so "Σκρουτζ" matches "ΣΚΡΟΎΤΖ". */
function foldName(name: string): string {
  return name.normalize("NFD").replace(/\p{M}/gu, "").toUpperCase();
}

function failure(text: string): CallToolResult {
  return { content: [{ type: "text", text }], isError: true };
}
