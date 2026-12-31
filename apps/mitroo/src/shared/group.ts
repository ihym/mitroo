// The companies that share people or partner companies with one, as
// related_companies sends them to the widget. GEMI does not record groups, so
// this is what its records have in common, never a statement that they are one.

export interface CompanyGroup {
  view: "group";
  afm: string;
  /** When the oldest register answer used was fetched, as an ISO timestamp. */
  asOf: string;
  result:
    | GroupFound
    /** GEMI lists nobody in the company, as for a sole trader. */
    | { status: "no-people"; company: GroupCompany }
    | { status: "not-found" }
    | { status: "no-key" }
    | { status: "error"; message: string };
}

export interface GroupFound {
  status: "found";
  company: GroupCompany;
  /** Whose names were looked for: the company's current people. */
  people: string[];
  /** Its other people, left out of a long list. */
  peopleLeft: number;
  /** Every company was read for the lookup on this day or later. */
  peopleAsOf: string;
  /** Companies that may name them, and how many GEMI was asked about. */
  possible: number;
  checked: number;
  /** One call's limit was reached, so asking again checks no more. */
  full: boolean;
  /** Those with the most in common first. */
  related: RelatedCompany[];
}

export interface GroupCompany {
  name: string;
  /** Its distinctive title, often the name on the door. */
  title: string | null;
  afm: string | null;
  legalType: string | null;
  status: string | null;
  municipality: string | null;
  /** Its main activity today. */
  activity: string | null;
}

export interface RelatedCompany extends GroupCompany {
  /** The company's own people and partner companies that this one lists too. */
  shared: SharedHolder[];
  /** One lists the other as a partner. */
  ownership: "owns-it" | "owned-by-it" | null;
  /** More in common than one name, which may be a namesake's. */
  close: boolean;
}

export interface SharedHolder {
  name: string;
  kind: "person" | "company";
  /** Their share of this company, as GEMI states it. */
  share: string | null;
}
