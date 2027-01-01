// Whose a tax ID is. GEMI has some on several companies, and public bodies file
// many receivers under one.

import type { GemiCompany } from "@mitroo/sources/gemi";
import type { CompanyOverview } from "../shared/overview";
import { BRANCHES } from "./people-lookup";
import { joinInitials, readings } from "./text";

/** Names enough to see that a tax ID is not one company's. */
export const MAX_SHARED = 5;
const ACTIVE = "Ενεργή";

/** Names enough to see that they are not one receiver's. */
const MAX_NAMES = 3;

/**
 * The company to show for a tax ID. Of every four that GEMI has on several
 * records, one had a closed record first and an active one after it (3,000
 * read, 1 January 2027): mostly a firm that registered again.
 */
export function companyOf(records: GemiCompany[]): GemiCompany | undefined {
  const companies = records.filter(isCompany);
  return (
    companies.find(({ status }) => status?.descr === ACTIVE) ??
    companies[0] ??
    records.find(({ isBranch }) => !isBranch) ??
    records[0]
  );
}

/** Whether a record is a company's own. Not every branch is marked as one. */
export function isCompany({ isBranch, arGemi }: GemiCompany): boolean {
  return !isBranch && arGemi % BRANCHES === 0;
}

/**
 * Why nothing filed under a tax ID can be given to one company: several
 * active ones, of different names, have it. Some are typing mistakes, and
 * some a number that GEMI and public bodies write when they have none.
 */
export function sharedAfm({ afm, register }: CompanyOverview): string | null {
  if (register.status !== "found") return null;
  const { company } = register;
  const active = company.sameAfm.filter(({ status }) => status === ACTIVE);
  if (company.status !== ACTIVE || !active.length) return null;
  const names = [company, ...active].map(({ name }) => name);
  return `GEMI has ${names.length} active companies of different names with ΑΦΜ ${afm}: ${names
    .slice(0, MAX_SHARED)
    .join(
      "; ",
    )}${names.length > MAX_SHARED ? "; and more" : ""}. Contracts and payments are filed by tax ID, so there is no telling whose they are.`;
}

/**
 * The commonest name, when most of the entries agree with it.
 * Otherwise the commonest few: bodies file many receivers under one tax ID,
 * such as every tax office, or taxis, staff and others under a made-up one.
 */
export function commonName(counts: Map<string, number>): string | null {
  const ranked = [...counts].sort((a, b) => b[1] - a[1]);
  const [top] = ranked;
  if (!top) return null;
  let all = 0;
  let agreeing = 0;
  for (const [name, count] of ranked) {
    all += count;
    if (namesAgree(name, top[0])) agreeing += count;
  }
  if (agreeing * 2 > all) return top[0];

  const different: string[] = [];
  for (const [name] of ranked) {
    if (!different.some((other) => namesAgree(name, other))) {
      different.push(name);
    }
  }
  return `${different.slice(0, MAX_NAMES).join(" / ")}${
    different.length > MAX_NAMES ? " / …" : ""
  }`;
}

/**
 * Whether two spellings can be of one name: any word of theirs sounds the
 * same. Of 21 tax IDs on two active companies, 18 were one person written in
 * two ways, as ΚΩΝ/ΝΟΣ and ΚΩΝΣΤΑΝΤΙΝΟΣ or in Latin letters (1 January 2027).
 */
export function namesAgree(one: string, other: string): boolean {
  const share = (length: number) => {
    const [words, others] = [soundsOf(one, length), soundsOf(other, length)];
    if (!words.size || !others.size) return null;
    return [...words].some((word) => others.has(word));
  };
  // Long words first, which leaves out ΤΟΥ, ΣΥΖ. and ΣΙΑ; WEI JI has none.
  return share(4) ?? share(2) ?? one === other;
}

function soundsOf(name: string, length: number): Set<string> {
  return new Set(
    joinInitials(name)
      .split(/[^\p{L}\p{M}\d]+/u)
      .filter((word) => word.length >= length)
      .flatMap(readings),
  );
}
