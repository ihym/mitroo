// The company overview the server sends the widget as `structuredContent`.
// Hosts keep structured content out of the model's context, so it can carry
// every row the widget shows; the model reads the tool's text summary instead.

export interface CompanyOverview {
  view: "company";
  afm: string;
  /** When the oldest register answer used was fetched, as an ISO timestamp. */
  asOf: string;
  /** GEMI's name, else the name a contract or payment used. */
  name: string | null;
  period: OverviewPeriod;
  register: RegisterSection;
  contracts: Section<ContractsData>;
  payments: Section<PaymentsData>;
  debts: DebtsSection;
}

export interface OverviewPeriod {
  from: string;
  to: string;
  /** The calendar year, or null for the 12 months up to today. */
  year: number | null;
}

export type Section<T> =
  | ({ status: "ok" } & T)
  | { status: "error"; message: string };

export type RegisterSection =
  | { status: "found"; company: RegisterCompany }
  | { status: "not-found" }
  | { status: "no-key" }
  | { status: "error"; message: string };

/**
 * Whether ΑΑΔΕ lists the company among legal entities with debts over
 * 150.000 € overdue for more than a year. The figures are of one day, `asOf`,
 * whatever the overview's period; `url` is where a person can check them.
 */
export type DebtsSection =
  | ({ status: "listed"; asOf: string; url: string } & PublishedDebts)
  | { status: "not-listed"; asOf: string; url: string }
  /** A natural person's tax ID; ΑΑΔΕ lists them apart, and mitroo does not look. */
  | { status: "individual" }
  | { status: "error"; message: string };

/**
 * Amounts in euros as ΑΑΔΕ prints them; null is "none published", which is
 * not zero, since smaller and newer debts are left out.
 */
export interface PublishedDebts {
  /** The name ΑΑΔΕ lists it under. */
  name: string;
  state: {
    tax: number | null;
    customs: number | null;
    surcharges: number | null;
    total: number;
  } | null;
  efka: {
    base: number | null;
    surcharges: number | null;
    total: number;
  } | null;
}

export interface RegisterCompany {
  arGemi: number;
  name: string;
  /** Companies of other names that GEMI has under the same tax ID. */
  sameAfm: { name: string; status: string | null }[];
  /** English names and distinctive titles, Greek and English. */
  otherNames: string[];
  legalType: string | null;
  status: string | null;
  /** When the status last changed, YYYY-MM-DD. */
  statusSince: string | null;
  incorporationDate: string | null;
  gemiOffice: string | null;
  address: string | null;
  municipality: string | null;
  prefecture: string | null;
  website: string | null;
  email: string | null;
  objective: string | null;
  /** Current activity codes (ΚΑΔ); `type` is GEMI's own label, such as main or secondary. */
  activities: { code: string; description: string; type: string | null }[];
  /** Current and former roles, current first. */
  people: RegisterPerson[];
  /** Share capital and shares as GEMI states them, already formatted. */
  capital: { label: string; value: string }[];
  /** GEMI numbers of the company's branches; the widget loads them on demand. */
  branches: number[];
  /** Branches the overview's search already brought, so none is asked again. */
  branchDetails: Branch[];
  /** Assembly decisions and founding documents, newest first. */
  filings: Filing[];
  /** Filings of financial statements, newest first; not cut like `filings`. */
  statements: StatementsFiling[];
  /** Why GEMI did not give the filings, which are then empty; null if it did. */
  filingsError: string | null;
}

/** A filing of a year's financial statements, which read_document can open. */
export interface StatementsFiling {
  /**
   * The financial year it most likely covers: the one before the meeting
   * that approved it. The file's first page states it exactly.
   */
  year: number | null;
  /** When GEMI registered it. */
  date: string | null;
  kak: string;
  url: string | null;
}

export interface RegisterPerson {
  /** A person's or a company's name, as GEMI records it. */
  name: string;
  /** A company holds a role when GEMI names a business, not a person. */
  kind: "person" | "company";
  /** Listed among the partners or shareholders, not only in management. */
  partner: boolean;
  role: string | null;
  since: string | null;
  /** When the role ended, or when a current term ends; often unset. */
  until: string | null;
  /** Whether the role holds today: no end date, or one still ahead. */
  current: boolean;
  /** Whether they can sign for the company alone or only jointly. */
  representation: "alone" | "jointly" | null;
  /** A shareholding, as GEMI states it. */
  share: string | null;
}

export interface Filing {
  date: string | null;
  subject: string | null;
  summary: string | null;
  /** The body that decided, such as the general assembly. */
  decidedBy: string | null;
  /** GEMI's registration number (ΚΑΚ). */
  kak: string | null;
  status: string | null;
  url: string | null;
}

/** A branch, as the app-only company_branches tool returns it. */
export interface Branch {
  arGemi: number;
  name: string | null;
  address: string | null;
  municipality: string | null;
  status: string | null;
}

export interface ContractsData {
  /** Every act KIMDIS matched, amendments and those past the read limit included. */
  total: number;
  complete: boolean;
  /** Contracts read that amend no earlier act. */
  contracts: number;
  /** Acts read that amend an earlier contract; listed, never counted. */
  amendments: number;
  /**
   * The contracts read that the company signed alone, each once: cancelled
   * ones and amendments, which restate an earlier value, are left out.
   */
  valueWithoutVat: number;
  /** The whole value of contracts signed with other contractors as well. */
  jointValueWithoutVat: number;
  /** Counted contracts titled as amendments: how many, and their value. */
  titledAmendments: { count: number; valueWithoutVat: number };
  items: ContractItem[];
}

export interface ContractItem {
  referenceNumber: string;
  title: string | null;
  /** An amendment repeats the original's, so lists sort by `filedDate`. */
  signedDate: string | null;
  /** When it was filed with KIMDIS, which the period is counted by. */
  filedDate: string | null;
  authority: string | null;
  procedure: string | null;
  amountWithoutVat: number | null;
  /** Cancelled or revoked; listed but left out of the totals. */
  cancelled: boolean;
  /** Amends an earlier act and restates its value; listed, not counted. */
  amendment: boolean;
  /**
   * Titled as an amendment, extension or substitution though KIMDIS links
   * it to nothing. Counted, as some add money, but some restate a value.
   */
  titledAmendment: boolean;
  /** Signed with other contractors too; KIMDIS gives one value for all. */
  joint: boolean;
}

export interface PaymentsData {
  /** Every Diavgeia decision naming the company as receiver. */
  total: number;
  complete: boolean;
  /** Sum of finalised payments (type Β.2.2) to this company. */
  paid: number;
  /** Decisions their body withdrew; listed but left out of every total. */
  revoked: number;
  /**
   * Counts and sums per decision type. Types repeat the same money as it
   * moves from award to commitment to payment, so never add them together.
   */
  byType: { typeId: string; label: string; count: number; amount: number }[];
  /** Bodies ranked by finalised payments. */
  topPayers: {
    afm: string | null;
    name: string;
    count: number;
    amount: number;
  }[];
  items: PaymentItem[];
}

export interface PaymentItem {
  ada: string;
  subject: string;
  issueDate: string;
  typeId: string;
  typeLabel: string;
  payer: string | null;
  revoked: boolean;
  /**
   * The part of the decision's amount that goes to this company; null when
   * the decision assigns it none, or shares one total with other contractors.
   */
  amount: number | null;
}

/** The decision type for a finalised payment (ΟΡΙΣΤΙΚΟΠΟΙΗΣΗ ΠΛΗΡΩΜΗΣ). */
export const PAYMENT_TYPE_ID = "Β.2.2";

export function diavgeiaDecisionUrl(ada: string): string {
  return `https://diavgeia.gov.gr/decision/view/${encodeURIComponent(ada)}`;
}

export function kimdisContractUrl(referenceNumber: string): string {
  return `https://cerpp.eprocurement.gov.gr/khmdhs-opendata/contract/attachment/${encodeURIComponent(referenceNumber)}`;
}

/** An OpenStreetMap search for an address, for map links. */
export function mapUrl(...parts: (string | null)[]): string {
  const query = parts.filter(Boolean).join(", ");
  return `https://www.openstreetmap.org/search?query=${encodeURIComponent(query)}`;
}
