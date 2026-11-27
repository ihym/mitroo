// Who owns a company, as company_ownership sends it to the widget: the
// company, its current partners, and for each partner that is a company, that
// company's own partners, a few levels up. People end a branch.

import type { CompanyMatch } from "./search";

export interface OwnershipGraph {
  view: "ownership";
  afm: string;
  /** When the oldest register answer used was fetched, as an ISO timestamp. */
  asOf: string;
  result:
    | { status: "found"; root: OwnedCompany }
    | { status: "not-found" }
    | { status: "no-key" }
    | { status: "error"; message: string };
}

export interface OwnedCompany {
  name: string;
  afm: string;
  arGemi: number;
  legalType: string | null;
  status: string | null;
  /** Current partners and shareholders as GEMI lists them; often none for an ΑΕ. */
  owners: Owner[];
}

export interface Owner {
  /** As the owned company's record spells it. */
  name: string;
  /** Every current role under that name in the owned company. */
  roles: string[];
  /** As GEMI states it; often unset, even for a sole partner. */
  share: string | null;
  since: string | null;
  holder: Holder;
}

export type Holder =
  | { kind: "person" }
  /** A company found in GEMI by name and followed. */
  | { kind: "company"; found: OwnedCompany }
  /** A company already shown elsewhere in the graph, so not repeated. */
  | { kind: "company"; repeat: { afm: string; arGemi: number } }
  | { kind: "company"; unresolved: Unresolved };

export type Unresolved =
  /** GEMI has no company by that name, as for one registered abroad. */
  | { reason: "not-in-gemi" }
  /** Several companies have that name, and nothing tells them apart. */
  | { reason: "several"; candidates: CompanyMatch[] }
  /** Past the levels or lookups one call may spend. */
  | { reason: "limit" }
  /** GEMI failed or was too slow; asking again may follow it. */
  | { reason: "failed"; message: string };
