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

/** One line of an act: what is bought, how much of it and for how much. */
const itemSchema = z.object({
  shortDescription: z.string().nullish(),
  cpvs: z.array(codeSchema).nullish(),
  quantity: z.number().nullish(),
  /** The unit the quantity counts: Τεμάχιο, Λίτρο, Μήνας. */
  type: codeSchema.nullish(),
  /** For the whole quantity, not for each unit. */
  costWithoutVAT: z.number().nullish(),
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
  /**
   * The act this one amends. KIMDIS files each amendment, extension or
   * corrected filing as a contract of its own, most restating the whole
   * contract's value, so counting them adds the same money again.
   */
  prevReferenceNo: z.string().nullish(),
  totalCostWithoutVAT: z.number().nullish(),
  totalCostWithVAT: z.number().nullish(),
  /** Several contractors share the one value above; KIMDIS gives no split. */
  contractingDataDetails: z
    .object({ contractingMembersDataList: z.array(contractorSchema).nullish() })
    .nullish(),
  objectDetailsList: z.array(itemSchema).nullish(),
});

/**
 * An award decision (απόφαση ανάθεσης or κατακύρωσης). Small purchases often
 * stop here, with no contract filed after it.
 */
export const kimdisAwardSchema = z.object({
  referenceNumber: z.string(),
  title: z.string().nullish(),
  submissionDate: z.string().nullish(),
  signedDate: z.string().nullish(),
  cancelled: z.boolean().nullish(),
  revoked: z.boolean().nullish(),
  organization: codeSchema.nullish(),
  procedureType: codeSchema.nullish(),
  /** Whether it amends an earlier award, whose value it then restates. */
  amendPreviousAuction: z.boolean().nullish(),
  totalCostWithoutVAT: z.number().nullish(),
  contractingDataDetails: z
    .object({ contractingMembersDataList: z.array(contractorSchema).nullish() })
    .nullish(),
  objectDetailsList: z.array(itemSchema).nullish(),
});

/** A tender notice (πρόσκληση, προκήρυξη, διακήρυξη) inviting offers. */
export const kimdisNoticeSchema = z.object({
  referenceNumber: z.string(),
  title: z.string().nullish(),
  submissionDate: z.string().nullish(),
  /** The deadline for offers, in Greek local time without an offset. */
  finalSubmissionDate: z.string().nullish(),
  organization: codeSchema.nullish(),
  organizationVatNumber: z.string().nullish(),
  noticeType: codeSchema.nullish(),
  typeOfProcedure: codeSchema.nullish(),
  contractType: codeSchema.nullish(),
  totalCostWithoutVAT: z.number().nullish(),
  totalCostWithVAT: z.number().nullish(),
  /** NUTS region, such as EL434 Χανιά. */
  nutsCode: codeSchema.nullish(),
  nutsCity: z.string().nullish(),
  cancelled: z.boolean().nullish(),
  revoked: z.boolean().nullish(),
  objectDetails: z.array(itemSchema).nullish(),
});

/** Any act by its ΑΔΑΜ: the fields every kind shares. */
export const kimdisActSchema = z.object({
  referenceNumber: z.string(),
  title: z.string().nullish(),
  submissionDate: z.string().nullish(),
  totalCostWithoutVAT: z.number().nullish(),
  organization: codeSchema.nullish(),
  cancelled: z.boolean().nullish(),
  revoked: z.boolean().nullish(),
  contractingDataDetails: z
    .object({ contractingMembersDataList: z.array(contractorSchema).nullish() })
    .nullish(),
});

/**
 * The acts linked to one procurement, by kind. A trailing "*" marks an act
 * that amends another, such as a contract modification.
 */
const chainSchema = z.object({
  requests: z.array(z.string()).nullish(),
  approvedRequests: z.array(z.string()).nullish(),
  notices: z.array(z.string()).nullish(),
  auctions: z.array(z.string()).nullish(),
  contracts: z.array(z.string()).nullish(),
  payments: z.array(z.string()).nullish(),
});

function pageSchema<T extends z.ZodType>(item: T) {
  return z.object({
    content: z.array(item),
    totalElements: z.number(),
    totalPages: z.number(),
    /** Zero-based page number. */
    number: z.number(),
    size: z.number(),
    last: z.boolean(),
  });
}

const contractPageSchema = pageSchema(kimdisContractSchema);
const awardPageSchema = pageSchema(kimdisAwardSchema);
const actPageSchema = pageSchema(kimdisActSchema);
const noticePageSchema = pageSchema(kimdisNoticeSchema);

export type KimdisContract = z.infer<typeof kimdisContractSchema>;
export type KimdisContractPage = z.infer<typeof contractPageSchema>;
export type KimdisAward = z.infer<typeof kimdisAwardSchema>;
export type KimdisItem = z.infer<typeof itemSchema>;
export type KimdisNotice = z.infer<typeof kimdisNoticeSchema>;
export type KimdisNoticePage = z.infer<typeof noticePageSchema>;
export type KimdisAct = z.infer<typeof kimdisActSchema>;
export type KimdisChain = z.infer<typeof chainSchema>;
export type KimdisActKind =
  | "request"
  | "notice"
  | "auction"
  | "contract"
  | "payment";

/** A subset of the API's ContractSearchCriteria. Dates are YYYY-MM-DD. */
export interface KimdisContractSearch {
  /** The contractor's tax ID. */
  vatNumber?: string;
  /** At most 30 characters. */
  contractorName?: string;
  title?: string;
  /** Diavgeia's ids: all 206 bodies compared had the same one in both. */
  organizations?: readonly string[];
  /** Eight digits each, with or without the check digit. */
  cpvItems?: readonly string[];
  /** One of KIMDIS_PROCEDURES. */
  procedureType?: string;
  dateFrom?: string;
  dateTo?: string;
  totalCostFrom?: number;
  totalCostTo?: number;
  referenceNumber?: string;
}

/**
 * A subset of AuctionSearchCriteria. Its totalCostFrom and totalCostTo are
 * left out: KIMDIS finds no award at all with either (30 December 2026).
 */
export type KimdisAwardSearch = Omit<
  KimdisContractSearch,
  "totalCostFrom" | "totalCostTo"
>;

/** Procedures by KIMDIS's keys, the same for notices, awards and contracts. */
export const KIMDIS_PROCEDURES = {
  open: "1",
  restricted: "2",
  competitive_dialogue: "4",
  direct_award: "6",
  competitive_negotiation: "7",
  innovation_partnership: "11",
  negotiation_without_notice: "12",
} as const;

/**
 * A subset of NoticeSearchCriteria. `dateFrom`/`dateTo` are YYYY-MM-DD;
 * the deadline bounds are "YYYY-MM-DD HH:mm", the only form KIMDIS accepts.
 */
export interface KimdisNoticeSearch {
  /** Part of the title, which KIMDIS keeps in Greek. */
  title?: string;
  organizations?: readonly string[];
  cpvItems?: readonly string[];
  procedureType?: string;
  dateFrom?: string;
  dateTo?: string;
  finalDateFrom?: string;
  finalDateTo?: string;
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
  const day = (value: string) => Date.parse(value.slice(0, 10));
  return (day(to) - day(from)) / 86_400_000 + 1;
}

export interface KimdisClientOptions extends TransportOptions {
  baseUrl?: string;
}

export interface KimdisListOptions {
  maxPages?: number;
  /** Asked before each further page: whether to stop with those read. */
  enough?: () => boolean;
}

export interface KimdisContractList {
  contracts: KimdisContract[];
  /** How many contracts match, including any that were not read. */
  total: number;
  /** False when the read stopped before the last page. */
  complete: boolean;
}

export interface KimdisAwardList {
  awards: KimdisAward[];
  total: number;
  complete: boolean;
}

export interface KimdisNoticeList {
  notices: KimdisNotice[];
  total: number;
  complete: boolean;
}

/**
 * KIMDIS refuses a CPV code without its check digit and finds nothing for a
 * wrong one, but takes several codes at once, so it gets all ten.
 */
function withCheckDigits(codes: readonly string[]): string[] {
  return codes.flatMap((code) =>
    Array.from({ length: 10 }, (_, digit) => `${code.slice(0, 8)}-${digit}`),
  );
}

export function createKimdisClient(options: KimdisClientOptions = {}) {
  const baseUrl = options.baseUrl ?? KIMDIS_BASE_URL;

  async function searchPage<T extends z.ZodType>(
    path: string,
    criteria: KimdisContractSearch | KimdisNoticeSearch,
    page: number,
    schema: ReturnType<typeof pageSchema<T>>,
  ): Promise<z.infer<ReturnType<typeof pageSchema<T>>>> {
    const ranges = criteria as Record<string, string | undefined>;
    if (
      spanDays(ranges.dateFrom, ranges.dateTo) > KIMDIS_MAX_RANGE_DAYS ||
      spanDays(ranges.finalDateFrom, ranges.finalDateTo) > KIMDIS_MAX_RANGE_DAYS
    ) {
      throw new RangeError(
        "KIMDIS silently cuts long date ranges; search one quarter at a time",
      );
    }
    const url = `${baseUrl}/${path}?page=${page}`;
    const response = await send(
      url,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "application/json",
        },
        body: JSON.stringify({
          ...criteria,
          cpvItems: criteria.cpvItems && withCheckDigits(criteria.cpvItems),
        }),
      },
      options,
    );
    if (response.status === 404) {
      await emptyOr404(url, response);
      return {
        content: [],
        totalElements: 0,
        totalPages: 0,
        number: page,
        size: 50,
        last: true,
      };
    }
    return schema.parse(await readJson(SOURCE, url, response));
  }

  /** Reads pages of 50 one after another; the first one in any case. */
  async function listPages<T>(
    search: (page: number) => Promise<{
      content: T[];
      totalElements: number;
      last: boolean;
    }>,
    maxPages: number,
    enough: () => boolean = () => false,
  ): Promise<{ items: T[]; total: number; complete: boolean }> {
    const items: T[] = [];
    let total = 0;
    for (let page = 0; page < maxPages; page++) {
      if (page > 0 && enough()) break;
      const result = await search(page);
      items.push(...result.content);
      total = result.totalElements;
      if (result.last) return { items, total, complete: true };
    }
    return { items, total, complete: false };
  }

  /** One page of 50 contracts, newest submission first; the size is fixed. */
  function searchContracts(
    search: KimdisContractSearch,
    page = 0,
  ): Promise<KimdisContractPage> {
    return searchPage("contract", search, page, contractPageSchema);
  }

  /** One page of 50 tender notices, newest submission first. */
  function searchNotices(
    search: KimdisNoticeSearch,
    page = 0,
  ): Promise<KimdisNoticePage> {
    return searchPage("notice", search, page, noticePageSchema);
  }

  return {
    searchContracts,
    searchNotices,

    /** Every act linked to the procurement an act belongs to; null if unknown. */
    async getChain(referenceNumber: string): Promise<KimdisChain | null> {
      if (!isKimdisReference(referenceNumber)) {
        throw new Error(`Not a KIMDIS reference: ${referenceNumber}`);
      }
      const url = `${baseUrl}/adamChain/${referenceNumber}`;
      // KIMDIS answers 500 every time for some acts, often amendments, so
      // one retry is enough to ride out a blip.
      const response = await send(
        url,
        { headers: { accept: "application/json" } },
        { ...options, retries: Math.min(options.retries ?? 4, 1) },
      );
      if (response.status === 404) {
        await response.body?.cancel();
        return null;
      }
      return chainSchema.parse(await readJson(SOURCE, url, response));
    },

    /** One act by its ΑΔΑΜ, whatever its kind; null if KIMDIS has none. */
    async getAct(referenceNumber: string): Promise<KimdisAct | null> {
      const kind = kimdisActKind(referenceNumber);
      if (!kind) throw new Error(`Not a KIMDIS reference: ${referenceNumber}`);
      const page = await searchPage(
        kind,
        { referenceNumber },
        0,
        actPageSchema,
      );
      return page.content[0] ?? null;
    },

    async listContracts(
      search: KimdisContractSearch,
      { maxPages = 10, enough }: KimdisListOptions = {},
    ): Promise<KimdisContractList> {
      const { items, ...rest } = await listPages(
        (page) => searchContracts(search, page),
        maxPages,
        enough,
      );
      return { contracts: items, ...rest };
    },

    /** Award decisions, newest submission first. */
    async listAwards(
      search: KimdisAwardSearch,
      { maxPages = 10, enough }: KimdisListOptions = {},
    ): Promise<KimdisAwardList> {
      const { items, ...rest } = await listPages(
        (page) => searchPage("auction", search, page, awardPageSchema),
        maxPages,
        enough,
      );
      return { awards: items, ...rest };
    },

    async listNotices(
      search: KimdisNoticeSearch,
      { maxPages = 4, enough }: KimdisListOptions = {},
    ): Promise<KimdisNoticeList> {
      const { items, ...rest } = await listPages(
        (page) => searchNotices(search, page),
        maxPages,
        enough,
      );
      return { notices: items, ...rest };
    },
  };
}

export type KimdisClient = ReturnType<typeof createKimdisClient>;

/**
 * An act's id (ΑΔΑΜ): two digits for the year, its kind, and nine digits,
 * such as 26SYMV017126952 for a contract or 26PROC020113355 for a notice.
 */
export function isKimdisReference(value: string): boolean {
  return /^\d{2}(REQ|PROC|AWRD|SYMV|PAY)\d{9}$/.test(value);
}

const KINDS = {
  REQ: "request",
  PROC: "notice",
  AWRD: "auction",
  SYMV: "contract",
  PAY: "payment",
} as const;

/** The kind of act an ΑΔΑΜ names, which is also its API path. */
export function kimdisActKind(referenceNumber: string): KimdisActKind | null {
  const code = /^\d{2}(REQ|PROC|AWRD|SYMV|PAY)\d{9}$/.exec(
    referenceNumber,
  )?.[1];
  return code ? KINDS[code as keyof typeof KINDS] : null;
}

/** The PDF KIMDIS keeps for a notice, contract or other act. */
export function kimdisAttachmentUrl(referenceNumber: string): string {
  const path = kimdisActKind(referenceNumber) ?? "contract";
  return `${KIMDIS_BASE_URL}/${path}/attachment/${encodeURIComponent(referenceNumber)}`;
}

// KIMDIS answers a search with no matches with 404 and a "No contracts found"
// message. Any other 404 is a real error.
async function emptyOr404(url: string, response: Response): Promise<void> {
  const body = await response.text();
  const message = z.object({ message: z.string() }).safeParse(safeJson(body))
    .data?.message;
  if (message && /^No .* found/.test(message)) return;
  throw new SourceHttpError(SOURCE, 404, url, body.slice(0, 500));
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}
