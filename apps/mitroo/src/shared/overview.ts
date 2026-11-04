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
}

export interface OverviewPeriod {
  from: string;
  to: string;
  /** The calendar year, or null for the 12 months up to today. */
  year: number | null;
}

export type Section<T> =
  ({ status: "ok" } & T) | { status: "error"; message: string };

export type RegisterSection =
  | { status: "found"; company: RegisterCompany }
  | { status: "not-found" }
  | { status: "no-key" }
  | { status: "error"; message: string };

export interface RegisterCompany {
  arGemi: number;
  name: string;
  legalType: string | null;
  status: string | null;
  incorporationDate: string | null;
  address: string | null;
  objective: string | null;
  /** Current activity codes (ΚΑΔ); `type` is GEMI's own label, such as main or secondary. */
  activities: { code: string; description: string; type: string | null }[];
  people: { name: string; role: string | null; since: string | null }[];
}

export interface ContractsData {
  /** Every match in KIMDIS, including contracts past the read limit. */
  total: number;
  complete: boolean;
  /** Sum over the contracts read, excluding cancelled ones. */
  valueWithoutVat: number;
  items: ContractItem[];
}

export interface ContractItem {
  referenceNumber: string;
  title: string | null;
  signedDate: string | null;
  authority: string | null;
  procedure: string | null;
  amountWithoutVat: number | null;
  /** Cancelled or revoked; listed but left out of the totals. */
  cancelled: boolean;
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
