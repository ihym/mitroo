// The search results find_company sends the widget as `structuredContent`.

export interface CompanySearch {
  view: "search";
  query: string;
  /** KIMDIS only knows companies that signed a public contract. */
  source: "gemi" | "kimdis";
  matches: CompanyMatch[];
}

export interface CompanyMatch {
  name: string;
  afm: string;
  /** Status and municipality, when GEMI provides them. */
  detail: string | null;
}
