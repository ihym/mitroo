// What public_body sends the widget: who one public body paid, and how much.

import type { OverviewPeriod, Section } from "./overview";

export interface BodyOverview {
  view: "body";
  body: PublicBody;
  period: OverviewPeriod;
  /** When the oldest register answer used was fetched, as an ISO timestamp. */
  asOf: string;
  payments: Section<BodyPayments>;
}

export interface PublicBody {
  /** Diavgeia's id for the body. */
  uid: string;
  name: string;
  afm: string | null;
  category: string | null;
  /** The body it reports to, such as a ministry or a municipality. */
  supervisor: string | null;
}

export interface BodyPayments {
  /** Finalised payments (Β.2.2) in the period, read or not. */
  total: number;
  read: number;
  complete: boolean;
  /** The sum over the payments read, revoked ones left out. */
  paid: number;
  /** Of those read, how many name no receiver or amount on Diavgeia. */
  withoutAmount: number;
  receivers: number;
  /** Receivers ranked by amount. */
  top: BodyReceiver[];
}

export interface BodyReceiver {
  /** Left out for an individual, whose tax ID is personal. */
  afm: string | null;
  name: string;
  amount: number;
  count: number;
  /** The ΑΔΑ of its largest payment, which read_document can open. */
  largestAda: string | null;
  /** Most likely a natural person, such as a sole trader (`likelyPerson`). */
  person: boolean;
}
