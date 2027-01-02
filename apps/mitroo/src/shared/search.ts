// The search results find_company sends the widget as `structuredContent`.

export interface CompanySearch {
  view: "search";
  query: string;
  /** KIMDIS only knows companies that signed a public contract. */
  source: "gemi" | "kimdis";
  /** Why GEMI was not used although a key is set, such as a timeout. */
  gemiError: string | null;
  /** GEMI compared whole names, so longer ones may be missing. */
  longNamesMissing: boolean;
  /** mitroo is still getting its names file, so the next search finds more. */
  namesDownloading: boolean;
  /** From the names file alone (company-names.ts), which leaves them out. */
  soleTradersMissing: boolean;
  matches: CompanyMatch[];
  /** More companies match than are listed. */
  more: boolean;
}

export interface CompanyMatch {
  name: string;
  afm: string;
  /** Status and municipality, when GEMI provides them. */
  detail: string | null;
}
