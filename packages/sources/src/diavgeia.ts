// Client for the Diavgeia OpenData API, where public bodies publish their
// decisions and payments. No key is needed. See ../context.md for its quirks.

import { z } from "zod";
import { readJson, send, type TransportOptions } from "./http";

const SOURCE = "Diavgeia";
export const DIAVGEIA_BASE_URL = "https://diavgeia.gov.gr/opendata";

export const diavgeiaDecisionSchema = z.object({
  /** The decision's unique ID (ΑΔΑ). */
  ada: z.string(),
  protocolNumber: z.string().nullish(),
  subject: z.string(),
  /** Milliseconds since the epoch. */
  issueDate: z.number(),
  organizationId: z.string(),
  decisionTypeId: z.string(),
  status: z.string().nullish(),
  url: z.string().nullish(),
  documentUrl: z.string().nullish(),
  // The fields depend on the decision type; read them with the helpers below.
  extraFieldValues: z.record(z.string(), z.unknown()).nullish(),
});

const searchResultSchema = z.object({
  info: z.object({
    query: z.string().nullish(),
    page: z.number(),
    size: z.number(),
    actualSize: z.number(),
    total: z.number(),
  }),
  decisions: z.array(diavgeiaDecisionSchema),
});

const beneficiarySchema = z.object({
  sponsorAFMName: z
    .object({ afm: z.string().nullish(), name: z.string().nullish() })
    .nullish(),
  expenseAmount: z
    .object({ amount: z.number(), currency: z.string() })
    .nullish(),
  cpv: z.string().nullish(),
});

export type DiavgeiaDecision = z.infer<typeof diavgeiaDecisionSchema>;
export type DiavgeiaSearchResult = z.infer<typeof searchResultSchema>;
export type DiavgeiaBeneficiary = z.infer<typeof beneficiarySchema>;

export interface DiavgeiaReceiverSearch {
  /** The receiving company's tax ID. */
  receiverAfm: string;
  /**
   * YYYY-MM-DD. Give both dates or neither; without them Diavgeia searches the
   * last six months. A range longer than 181 days fails; see
   * diavgeiaDateWindows.
   */
  from?: string;
  to?: string;
  page?: number;
  size?: number;
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Builds the advanced-search query; the plain `afm` parameter is ignored by Diavgeia. */
export function diavgeiaReceiverQuery(search: DiavgeiaReceiverSearch): string {
  const parts = [`receiverAFM:${search.receiverAfm.padStart(9, "0")}`];
  if (search.from !== undefined || search.to !== undefined) {
    if (!search.from || !search.to) {
      throw new Error("Diavgeia search needs both from and to, or neither");
    }
    if (!DATE.test(search.from) || !DATE.test(search.to)) {
      throw new Error("Diavgeia search dates must be YYYY-MM-DD");
    }
    parts.push(
      `issueDate:[DT(${search.from}T00:00:00) TO DT(${search.to}T23:59:59)]`,
    );
  }
  return parts.join(" AND ");
}

/** Diavgeia cuts a longer range to end this many days after it starts. */
const DIAVGEIA_MAX_WINDOW_DAYS = 180;

/**
 * Splits a date range into the windows Diavgeia accepts, so history can be
 * read window by window instead of being silently cut short.
 */
export function diavgeiaDateWindows(
  from: string,
  to: string,
): { from: string; to: string }[] {
  if (!DATE.test(from) || !DATE.test(to)) {
    throw new Error("Diavgeia search dates must be YYYY-MM-DD");
  }
  const windows: { from: string; to: string }[] = [];
  // YYYY-MM-DD strings compare in date order.
  for (let start = from; start <= to;) {
    const limit = addDays(start, DIAVGEIA_MAX_WINDOW_DAYS);
    const end = limit < to ? limit : to;
    windows.push({ from: start, to: end });
    start = addDays(end, 1);
  }
  return windows;
}

/** Diavgeia calls a decision's beneficiaries "sponsors"; malformed entries are skipped. */
export function diavgeiaBeneficiaries(
  decision: DiavgeiaDecision,
): DiavgeiaBeneficiary[] {
  const entries = decision.extraFieldValues?.sponsor;
  if (!Array.isArray(entries)) return [];
  return entries.flatMap((entry) => {
    const parsed = beneficiarySchema.safeParse(entry);
    return parsed.success ? [parsed.data] : [];
  });
}

export interface DiavgeiaClientOptions extends TransportOptions {
  baseUrl?: string;
}

export function createDiavgeiaClient(options: DiavgeiaClientOptions = {}) {
  const baseUrl = options.baseUrl ?? DIAVGEIA_BASE_URL;

  return {
    async searchByReceiver(
      search: DiavgeiaReceiverSearch,
    ): Promise<DiavgeiaSearchResult> {
      const params = new URLSearchParams({
        q: diavgeiaReceiverQuery(search),
        page: String(search.page ?? 0),
        size: String(search.size ?? 100),
      });
      const url = `${baseUrl}/search/advanced.json?${params}`;
      const response = await send(
        url,
        { headers: { accept: "application/json" } },
        options,
      );
      const result = searchResultSchema.parse(
        await readJson(SOURCE, url, response),
      );
      // Diavgeia echoes the query it actually ran; a different end date means
      // it cut the range and the results are incomplete.
      const query = result.info.query;
      if (search.to && query && !query.includes(`DT(${search.to}T23:59:59)`)) {
        throw new Error(
          `Diavgeia narrowed the date range to ${query}; split it with diavgeiaDateWindows`,
        );
      }
      return result;
    },
  };
}

export type DiavgeiaClient = ReturnType<typeof createDiavgeiaClient>;

function addDays(date: string, days: number): string {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}
