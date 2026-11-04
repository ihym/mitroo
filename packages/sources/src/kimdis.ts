// Client for the KIMDIS OpenData API, the Greek public procurement register.
// No key is needed. Spec: https://cerpp.eprocurement.gov.gr/khmdhs-opendata/v3/api-docs

import { z } from "zod";
import { readJson, send, SourceHttpError, type TransportOptions } from "./http";

const SOURCE = "KIMDIS";
export const KIMDIS_BASE_URL =
  "https://cerpp.eprocurement.gov.gr/khmdhs-opendata";

const codeSchema = z.object({ key: z.string(), value: z.string() });

const contractorSchema = z.object({
  vatNumber: z.string().nullish(),
  name: z.string().nullish(),
  greekVatNumber: z.boolean().nullish(),
  country: codeSchema.nullish(),
});

export const kimdisContractSchema = z.object({
  referenceNumber: z.string(),
  title: z.string().nullish(),
  /** When the contract was entered in KIMDIS; searches filter and sort by it. */
  submissionDate: z.string().nullish(),
  contractSignedDate: z.string().nullish(),
  startDate: z.string().nullish(),
  endDate: z.string().nullish(),
  cancelled: z.boolean().nullish(),
  revoked: z.boolean().nullish(),
  organization: codeSchema.nullish(),
  organizationVatNumber: z.string().nullish(),
  procedureType: codeSchema.nullish(),
  contractType: codeSchema.nullish(),
  diavgeiaADA: z.string().nullish(),
  totalCostWithoutVAT: z.number().nullish(),
  totalCostWithVAT: z.number().nullish(),
  contractingDataDetails: z
    .object({ contractingMembersDataList: z.array(contractorSchema).nullish() })
    .nullish(),
});

const contractPageSchema = z.object({
  content: z.array(kimdisContractSchema),
  totalElements: z.number(),
  totalPages: z.number(),
  /** Zero-based page number. */
  number: z.number(),
  size: z.number(),
  last: z.boolean(),
});

export type KimdisContract = z.infer<typeof kimdisContractSchema>;
export type KimdisContractPage = z.infer<typeof contractPageSchema>;

/** A subset of the API's ContractSearchCriteria. Dates are YYYY-MM-DD. */
export interface KimdisContractSearch {
  /** The contractor's tax ID. */
  vatNumber?: string;
  contractorName?: string;
  title?: string;
  organizations?: readonly string[];
  cpvItems?: readonly string[];
  dateFrom?: string;
  dateTo?: string;
  totalCostFrom?: number;
  totalCostTo?: number;
  referenceNumber?: string;
}

/**
 * The longest date range searched in one go. KIMDIS answers longer ranges with
 * only their most recent part and no warning, so callers ask by quarter.
 */
export const KIMDIS_MAX_RANGE_DAYS = 92;

function spanDays(from?: string, to?: string): number {
  if (!from || !to) return 0;
  return (Date.parse(to) - Date.parse(from)) / 86_400_000 + 1;
}

export interface KimdisClientOptions extends TransportOptions {
  baseUrl?: string;
}

export interface KimdisContractList {
  contracts: KimdisContract[];
  /** How many contracts match, including any that were not read. */
  total: number;
  /** False when `maxPages` stopped the read before the last page. */
  complete: boolean;
}

export function createKimdisClient(options: KimdisClientOptions = {}) {
  const baseUrl = options.baseUrl ?? KIMDIS_BASE_URL;

  /** One page of 50 contracts, newest submission first; the size is fixed. */
  async function searchContracts(
    search: KimdisContractSearch,
    page = 0,
  ): Promise<KimdisContractPage> {
    if (spanDays(search.dateFrom, search.dateTo) > KIMDIS_MAX_RANGE_DAYS) {
      throw new RangeError(
        "KIMDIS silently cuts long date ranges; search one quarter at a time",
      );
    }
    const url = `${baseUrl}/contract?page=${page}`;
    const response = await send(
      url,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "application/json",
        },
        body: JSON.stringify(search),
      },
      options,
    );
    if (response.status === 404) {
      return emptyPageOr404(url, response, page);
    }
    return contractPageSchema.parse(await readJson(SOURCE, url, response));
  }

  return {
    searchContracts,

    /** Reads pages one after another, up to `maxPages` of 50. */
    async listContracts(
      search: KimdisContractSearch,
      { maxPages = 10 }: { maxPages?: number } = {},
    ): Promise<KimdisContractList> {
      const contracts: KimdisContract[] = [];
      let total = 0;
      for (let page = 0; page < maxPages; page++) {
        const result = await searchContracts(search, page);
        contracts.push(...result.content);
        total = result.totalElements;
        if (result.last) return { contracts, total, complete: true };
      }
      return { contracts, total, complete: false };
    },
  };
}

export type KimdisClient = ReturnType<typeof createKimdisClient>;

// KIMDIS answers a search with no matches with 404 and a "No contracts found"
// message. Any other 404 is a real error.
async function emptyPageOr404(
  url: string,
  response: Response,
  page: number,
): Promise<KimdisContractPage> {
  const body = await response.text();
  const message = z.object({ message: z.string() }).safeParse(safeJson(body))
    .data?.message;
  if (message && /^No .* found/.test(message)) {
    return {
      content: [],
      totalElements: 0,
      totalPages: 0,
      number: page,
      size: 50,
      last: true,
    };
  }
  throw new SourceHttpError(SOURCE, 404, url, body.slice(0, 500));
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}
