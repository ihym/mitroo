// The side-by-side comparison compare_companies sends the widget.

import type { OverviewPeriod } from "./overview";

export interface CompanyComparison {
  view: "compare";
  period: OverviewPeriod;
  /** When the oldest register answer used was fetched, as an ISO timestamp. */
  asOf: string;
  companies: ComparedCompany[];
}

export interface ComparedCompany {
  afm: string;
  name: string | null;
  /** Why a register's figures are missing, such as "KIMDIS answered HTTP 503". */
  errors: string[];
  /** Null when GEMI is not connected or has no record. */
  register: {
    legalType: string | null;
    status: string | null;
    incorporationDate: string | null;
  } | null;
  /** Null when KIMDIS did not answer. */
  contracts: {
    count: number;
    valueWithoutVat: number;
    /** The contracting authority with the largest total. */
    topAuthority: { name: string; value: number } | null;
    complete: boolean;
  } | null;
  /** Null when Diavgeia did not answer. */
  payments: {
    paid: number;
    /** Finalised payments (Β.2.2), the ones `paid` adds up. */
    count: number;
    decisions: number;
    revoked: number;
    topPayer: { name: string; amount: number } | null;
    complete: boolean;
  } | null;
}
