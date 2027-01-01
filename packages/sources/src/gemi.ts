// Client for the GEMI OpenData API, the Greek business register. Schemas
// follow the API's published Swagger 2.0 spec at
// https://opendata-api.businessportal.gr/api-docs, corrected where real
// answers differ. A key may make 8 requests a minute; its public site is
// behind a reCAPTCHA and is not to be crawled instead. The spec's test key
// (api-docs-key) is refused; support@uhc.gr raises a key's limit.

import { z } from "zod";
import { readJson, send, SourceHttpError, type TransportOptions } from "./http";

const SOURCE = "GEMI";
export const GEMI_BASE_URL =
  "https://opendata-api.businessportal.gr/api/opendata/v1";
/** The API rejects larger search pages. */
export const GEMI_MAX_PAGE_SIZE = 200;

// Real records sometimes leave a code's description empty (a null
// prefecture), and one such record must not sink a whole search.
const codeSchema = z.object({
  id: z.number().nullish(),
  descr: z.string().nullish(),
});

/** In GEMI's places and legal forms, code 0 says that it does not know. */
export function isUnknownCode(id: string | number | null | undefined) {
  return id != null && Number(id) === 0;
}
const knownCodeSchema = codeSchema.transform((code) =>
  isUnknownCode(code.id) ? { ...code, descr: null } : code,
);

/** GEMI fills a legal entity's personName with spaces; read as no name. */
const nameSchema = z
  .string()
  .nullish()
  .transform((name) => name?.trim() || null);

const personSchema = z.object({
  /** Set for a natural person. */
  personName: nameSchema,
  /** Set for a legal entity. */
  businessName: nameSchema,
  role: z.string().nullish(),
  dtFrom: z.string().nullish(),
  dtTo: z.string().nullish(),
  isRepresentativeAlone: z.boolean().nullish(),
  isRepresentativeInCommon: z.boolean().nullish(),
  percentage: z.string().nullish(),
  category: z.string().nullish(),
});

const activitySchema = z.object({
  activity: z.object({
    id: z.string(),
    descr: z.string().nullish(),
    kadVersion: z.string().nullish(),
  }),
  type: z.string().nullish(),
  dtFrom: z.string().nullish(),
  dtTo: z.string().nullish(),
});

// Undocumented in the spec; these are the fields real answers carry.
const capitalSchema = z.looseObject({
  capitalStock: z.number().nullish(),
  /** "Euro" rather than an ISO code. */
  currency: z.string().nullish(),
  /** Contributions outside capital (εξωκεφαλαιακές), in a private company. */
  ecsokefalaiikes: z.number().nullish(),
  /** Guarantee contributions (εγγυητικές), in a private company. */
  eggiitikes: z.number().nullish(),
});

const stockSchema = z.looseObject({
  /** The number of shares. */
  amount: z.number().nullish(),
  /** Nominal value of one share, in the capital's currency. */
  nominalPrice: z.number().nullish(),
  stockType: z.string().nullish(),
  stockTypeId: z.number().nullish(),
});

export const gemiCompanySchema = z.object({
  // The spec says integer; the API sends a string.
  arGemi: z.coerce.number(),
  afm: z.string().nullish(),
  coNameEl: z.string(),
  coNamesEn: z.array(z.string()).nullish(),
  coTitlesEl: z.array(z.string()).nullish(),
  coTitlesEn: z.array(z.string()).nullish(),
  municipality: knownCodeSchema.nullish(),
  prefecture: knownCodeSchema.nullish(),
  city: z.string().nullish(),
  street: z.string().nullish(),
  streetNumber: z.string().nullish(),
  zipCode: z.string().nullish(),
  poBox: z.string().nullish(),
  url: z.string().nullish(),
  email: z.string().nullish(),
  isBranch: z.boolean().nullish(),
  objective: z.string().nullish(),
  legalType: knownCodeSchema.nullish(),
  gemiOffice: codeSchema.nullish(),
  incorporationDate: z.string().nullish(),
  lastStatusChange: z.string().nullish(),
  status: codeSchema.nullish(),
  autoRegistered: z.boolean().nullish(),
  activities: z.array(activitySchema).nullish(),
  persons: z.array(personSchema).nullish(),
  capital: z.array(capitalSchema).nullish(),
  stocks: z.array(stockSchema).nullish(),
  branch: z.array(z.number()).nullish(),
});

const searchResultSchema = z.object({
  searchMetadata: z.object({
    totalCount: z.number(),
    resultsOffset: z.number(),
    // The spec types the page size as a string.
    resultsSize: z.coerce.number(),
  }),
  searchResults: z.array(gemiCompanySchema),
});

// Records one at a time, so one that breaks the schema does not lose its page.
const scanResultSchema = searchResultSchema.extend({
  searchResults: z.array(z.unknown()),
});

const documentSetSchema = z.object({
  decision: z
    .array(
      z.object({
        dateAssemblyDecided: z.string().nullish(),
        assembly: z.string().nullish(),
        summary: z.string().nullish(),
        kak: z.string().nullish(),
        decisionSubject: z.string().nullish(),
        decisionSubjectID: z.string().nullish(),
        dateAnnounced: z.string().nullish(),
        assemblyDecisionUrl: z.string().nullish(),
        dateRegistrated: z.string().nullish(),
        applicationStatusId: z.string().nullish(),
        applicationStatusDescription: z.string().nullish(),
        referenceKak: z.string().nullish(),
      }),
    )
    .nullish(),
  publication: z
    .array(z.object({ url: z.string().nullish(), kad: z.string().nullish() }))
    .nullish(),
});

// Entries differ by list (municipalities carry a prefectureId, offices an
// address), so unknown fields are kept.
const metadataEntrySchema = z.looseObject({
  id: z.union([z.number(), z.string()]),
  descr: z.string(),
  descrEn: z.string().nullish(),
  lastUpdated: z.string().nullish(),
});

export type GemiCompany = z.infer<typeof gemiCompanySchema>;
export type GemiCompanySearchResult = z.infer<typeof searchResultSchema>;
export type GemiDocumentSet = z.infer<typeof documentSetSchema>;
export type GemiMetadataEntry = z.infer<typeof metadataEntrySchema>;
export type GemiMetadataList =
  | "activities"
  | "prefectures"
  | "municipalities"
  | "companyStatuses"
  | "legalTypes"
  | "gemiOffices"
  | "assemblySubjects";

/**
 * Filing subjects (`decisionSubjectID`, from /metadata/assemblySubjects) that
 * approve or publish a year's financial statements, consolidated ones (48)
 * included. Liquidation balance sheets (11, 22, 72) and interim statements
 * for a dividend (95) are not a year's statements.
 */
export const GEMI_STATEMENT_SUBJECTS: ReadonlySet<string> = new Set([
  "4",
  "7",
  "8",
  "17",
  "42",
  "48",
  "78",
  "79",
]);

/** The legal form of a sole trader (ατομική), from /metadata/legalTypes. */
export const GEMI_SOLE_TRADER = 16;

/** Search filters; the API needs at least one and combines them with AND. */
export interface GemiCompanySearch {
  arGemi?: number;
  afm?: string;
  /**
   * Matches part of the name or the distinctive title, loosely: ΣΚΡΟΥΤΖ also
   * finds Σ.ΚΡΟΜΜΥΔΑΣ. Results come in GEMI number order, branches among
   * them, so rank them yourself.
   */
  name?: string;
  legalTypes?: readonly number[];
  gemiOffices?: readonly number[];
  municipalities?: readonly number[];
  prefectures?: readonly number[];
  statuses?: readonly number[];
  isActive?: boolean;
  /** Activity (KAD) codes. */
  activities?: readonly string[];
  /** A field name, prefixed with + for ascending or - for descending. */
  sortBy?: string;
  offset?: number;
  size?: number;
}

export function gemiSearchParams(search: GemiCompanySearch): URLSearchParams {
  const params = new URLSearchParams();
  const set = (key: string, value: string | number | boolean | undefined) => {
    if (value !== undefined && value !== "") params.set(key, String(value));
  };
  const list = (key: string, values?: readonly (string | number)[]) => {
    if (values?.length) params.set(key, values.join(","));
  };

  set("arGemi", search.arGemi);
  // GEMI stores tax IDs as 9-digit strings, so leading zeros matter.
  set("afm", search.afm?.padStart(9, "0"));
  set("name", search.name);
  list("legalTypes", search.legalTypes);
  list("gemiOffices", search.gemiOffices);
  list("municipalities", search.municipalities);
  list("prefectures", search.prefectures);
  list("statuses", search.statuses);
  set("isActive", search.isActive);
  list("activities", search.activities);
  if (!params.toString()) {
    throw new Error("GEMI company search needs at least one filter");
  }

  const size = search.size ?? GEMI_MAX_PAGE_SIZE;
  if (!Number.isInteger(size) || size < 1 || size > GEMI_MAX_PAGE_SIZE) {
    throw new RangeError(
      `GEMI search size must be 1 to ${GEMI_MAX_PAGE_SIZE}, got ${size}`,
    );
  }
  set("resultsSortBy", search.sortBy);
  set("resultsOffset", search.offset);
  set("resultsSize", size);
  return params;
}

export interface GemiClientOptions extends TransportOptions {
  apiKey: string;
  baseUrl?: string;
}

export function createGemiClient(options: GemiClientOptions) {
  const baseUrl = options.baseUrl ?? GEMI_BASE_URL;

  async function get(path: string) {
    const url = `${baseUrl}${path}`;
    const response = await send(
      url,
      { headers: { api_key: options.apiKey, accept: "application/json" } },
      options,
    );
    return { url, response };
  }

  return {
    async searchCompanies(
      search: GemiCompanySearch,
    ): Promise<GemiCompanySearchResult> {
      const { url, response } = await get(
        `/companies?${gemiSearchParams(search)}`,
      );
      // An empty 404 is how GEMI says that nothing matches (checked 1 January
      // 2027); a wrong address answers with a page.
      if (response.status === 404) {
        const body = await response.text();
        if (body) throw new SourceHttpError(SOURCE, 404, url, body);
        return {
          searchMetadata: { totalCount: 0, resultsOffset: 0, resultsSize: 0 },
          searchResults: [],
        };
      }
      return searchResultSchema.parse(await readJson(SOURCE, url, response));
    },

    /**
     * A page of a long read. Records that do not parse are left out but
     * counted, so the next offset is right and the read goes on.
     */
    async scanCompanies(search: GemiCompanySearch): Promise<{
      companies: GemiCompany[];
      count: number;
      total: number;
    }> {
      const { url, response } = await get(
        `/companies?${gemiSearchParams(search)}`,
      );
      const { searchMetadata, searchResults } = scanResultSchema.parse(
        await readJson(SOURCE, url, response),
      );
      return {
        companies: searchResults.flatMap((record) => {
          const company = gemiCompanySchema.safeParse(record);
          return company.success ? [company.data] : [];
        }),
        count: searchResults.length,
        total: searchMetadata.totalCount,
      };
    },

    /** Returns null when no company has that GEMI number. */
    async getCompany(arGemi: number): Promise<GemiCompany | null> {
      const { url, response } = await get(`/companies/${arGemi}`);
      if (response.status === 404) {
        await response.body?.cancel();
        return null;
      }
      return gemiCompanySchema.parse(await readJson(SOURCE, url, response));
    },

    /** A company's public decisions and publications; empty when it has none. */
    async getCompanyDocuments(arGemi: number): Promise<GemiDocumentSet> {
      const { url, response } = await get(`/companies/${arGemi}/documents`);
      if (response.status === 404) {
        await response.body?.cancel();
        return { decision: [], publication: [] };
      }
      return documentSetSchema.parse(await readJson(SOURCE, url, response));
    },

    async listMetadata(list: GemiMetadataList): Promise<GemiMetadataEntry[]> {
      const { url, response } = await get(`/metadata/${list}`);
      return z
        .array(metadataEntrySchema)
        .parse(await readJson(SOURCE, url, response));
    },
  };
}

export type GemiClient = ReturnType<typeof createGemiClient>;
