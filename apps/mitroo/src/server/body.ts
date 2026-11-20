// Who a public body pays: its finalised payments on Diavgeia, ranked by
// receiver.

import {
  diavgeiaBeneficiaries,
  type DiavgeiaOrganization,
} from "@mitroo/sources/diavgeia";
import { normalizeAfm } from "@mitroo/sources/afm";
import type { BodyOverview, BodyPayments, PublicBody } from "../shared/body";
import { PAYMENT_TYPE_ID, type OverviewPeriod } from "../shared/overview";
import { inQuarters, isoDate, unique, within } from "./periods";
import type { Sources } from "./sources";
import { fold } from "./text";

/** Up to 1,000 payments read per quarter; large bodies make more. */
const MAX_PAGES_PER_QUARTER = 10;
const PARALLEL_QUARTERS = 2;
const TOP_RECEIVERS = 25;
const MAX_MATCHES = 10;

/**
 * Bodies matching a tax ID, or a name or abbreviation, best first: an exact
 * name, then shorter names, so a municipality comes before its units. Names
 * match word by word, punctuation aside, so "Ηρακλείου Κρήτης" finds
 * "ΔΗΜΟΣ ΗΡΑΚΛΕΙΟΥ (ΚΡΗΤΗΣ)".
 */
export async function findBodies(
  sources: Sources,
  query: string,
): Promise<{ exact: PublicBody | null; matches: PublicBody[] }> {
  const organizations = await sources.organizations();
  const afm = normalizeAfm(query);
  const wanted = words(query);
  const matches = organizations
    .filter((organization) => {
      if (afm) return organization.vatNumber === afm;
      const label = words(organization.label);
      return (
        wanted.split(" ").every((word) => label.includes(word)) ||
        (organization.abbreviation &&
          fold(organization.abbreviation) === fold(query))
      );
    })
    .sort(
      (a, b) =>
        Number(words(b.label) === wanted) - Number(words(a.label) === wanted) ||
        a.label.length - b.label.length,
    )
    .slice(0, MAX_MATCHES)
    .map(publicBody);
  const exact =
    matches.length === 1 || (matches[0] && words(matches[0].name) === wanted)
      ? matches[0]!
      : null;
  return { exact, matches };
}

/** Folded, with punctuation turned to single spaces. */
function words(text: string): string {
  return fold(text)
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

export async function bodyById(
  sources: Sources,
  uid: string,
): Promise<PublicBody | null> {
  const organization = (await sources.organizations()).find(
    (entry) => entry.uid === uid,
  );
  return organization ? publicBody(organization) : null;
}

function publicBody(organization: DiavgeiaOrganization): PublicBody {
  return {
    uid: organization.uid,
    name: organization.label,
    afm: organization.vatNumber ?? null,
    category: organization.category ?? null,
    supervisor: organization.supervisorLabel ?? null,
  };
}

export async function loadBodyPayments(
  sources: Sources,
  body: PublicBody,
  period: OverviewPeriod,
  onQuarter?: () => void,
): Promise<BodyPayments> {
  const lists = await inQuarters(period, PARALLEL_QUARTERS, async (quarter) => {
    const list = await sources.diavgeia.listByOrganization(
      {
        organizationUid: body.uid,
        decisionTypeUid: PAYMENT_TYPE_ID,
        ...quarter,
      },
      { maxPages: MAX_PAGES_PER_QUARTER },
    );
    onQuarter?.();
    return list;
  });
  const decisions = unique(
    lists.flatMap((list) => list.decisions),
    (decision) => decision.ada,
  ).filter(
    (decision) =>
      within(isoDate(new Date(decision.issueDate)), period) &&
      decision.status !== "REVOKED" &&
      decision.status !== "PENDING_REVOCATION",
  );

  // Each body types receivers' names by hand, so key by tax ID and keep the
  // commonest spelling.
  const receivers = new Map<
    string,
    {
      afm: string | null;
      names: Map<string, number>;
      amount: number;
      count: number;
      largest: { ada: string; amount: number } | null;
    }
  >();
  for (const decision of decisions) {
    for (const entry of diavgeiaBeneficiaries(decision)) {
      const amount =
        entry.expenseAmount?.currency === "EUR"
          ? entry.expenseAmount.amount
          : 0;
      const name = entry.sponsorAFMName?.name?.replace(/\s+/g, " ").trim();
      const afm = entry.sponsorAFMName?.afm ?? null;
      const key = afm ?? (name ? fold(name) : null);
      if (!key) continue;
      const receiver = receivers.get(key) ?? {
        afm,
        names: new Map<string, number>(),
        amount: 0,
        count: 0,
        largest: null,
      };
      receiver.amount += amount;
      receiver.count++;
      if (!receiver.largest || amount > receiver.largest.amount) {
        receiver.largest = { ada: decision.ada, amount };
      }
      if (name) receiver.names.set(name, (receiver.names.get(name) ?? 0) + 1);
      receivers.set(key, receiver);
    }
  }
  const ranked = [...receivers.values()].sort((a, b) => b.amount - a.amount);
  const complete = lists.every((list) => list.complete);

  return {
    total: complete
      ? decisions.length
      : lists.reduce((sum, list) => sum + list.total, 0),
    read: decisions.length,
    complete,
    paid: ranked.reduce((sum, receiver) => sum + receiver.amount, 0),
    receivers: ranked.length,
    top: ranked.slice(0, TOP_RECEIVERS).map((receiver) => {
      const name =
        [...receiver.names].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
      const person = likelyPerson(name ?? "", receiver.afm);
      return {
        afm: person ? null : receiver.afm,
        name: name ?? (person ? "An individual" : (receiver.afm ?? "Unknown")),
        amount: receiver.amount,
        count: receiver.count,
        largestAda: receiver.largest?.ada ?? null,
        person,
      };
    }),
  };
}

/** Greek legal forms, dotted or not (Α.Ε., ΕΠΕ, Ι.Κ.Ε.), in a folded name. */
const LEGAL_FORMS =
  /(?<!\p{L})(Α\.?\s?Ε|Ε\.?\s?Π\.?\s?Ε|Ι\.?\s?Κ\.?\s?Ε|Ο\.?\s?Ε|Ε\.?\s?Ε|ΑΤΕ|ΑΒΕΕ|ΑΕΒΕ|ΑΕΕ)(?!\p{L})/u;
/** Foreign legal forms, as whole words, folded as names are. */
const FOREIGN_FORMS = [
  "LTD",
  "GMBH",
  "INC",
  "LLC",
  "PLC",
  "SA",
  "SRL",
  "AG",
  "BV",
].map(fold);
/** Word stems of organizations, folded as names are. */
const ORGANIZATIONS = [
  "ΕΤΑΙΡ",
  "ΑΝΩΝΥΜ",
  "ΣΥΝΕΤΑΙΡ",
  "ΚΟΙΝΟΠΡΑΞ",
  "ΜΟΝΟΠΡΟΣΩΠ",
  "ΟΡΓΑΝΙΣΜ",
  "ΔΗΜΟ",
  "ΠΕΡΙΦΕΡΕΙ",
  "ΥΠΟΥΡΓΕΙ",
  "ΤΑΜΕΙ",
  "ΕΠΙΤΡΟΠ",
  "ΝΟΣΟΚΟΜΕΙ",
  "ΠΑΝΕΠΙΣΤΗΜ",
  "ΙΔΡΥΜ",
  "ΣΥΝΔΕΣΜ",
  "ΕΠΙΜΕΛΗΤΗΡΙ",
  "ΣΥΛΛΟΓ",
  "ΕΝΩΣΗ",
  "ΣΩΜΑΤΕΙ",
  "ΕΚΚΛΗΣΙ",
  "ΜΗΤΡΟΠΟΛ",
  "ΕΦΟΡΕΙ",
  "ΑΡΧΗ",
  "ΓΡΑΦΕΙ",
  "ΟΜΙΛ",
  "ΕΛΛΑΣ",
  "ΕΛΛΗΝΙΚ",
  "GROUP",
  "HELLAS",
  "COMPANY",
].map(fold);

/**
 * Whether a receiver is most likely a natural person, such as a sole
 * trader, whom Diavgeia names with a personal tax ID: no legal form or kind
 * of organization in the name, and a tax ID outside the ranges legal
 * entities get (09…, 8…, 9…). It leans towards a person, since taking a
 * firm for one only hides that firm's tax ID.
 */
export function likelyPerson(name: string, afm: string | null): boolean {
  if (afm && /^(09|8|9)/.test(afm)) return false;
  const folded = fold(name);
  const words = folded.split(/[^\p{L}]+/u);
  return !(
    LEGAL_FORMS.test(folded) ||
    words.some((word) => FOREIGN_FORMS.includes(word)) ||
    ORGANIZATIONS.some((stem) => folded.includes(stem))
  );
}

export function describeBody(overview: BodyOverview): string {
  const { body, period, payments } = overview;
  const lines = [
    `${body.name}${body.afm ? ` (ΑΦΜ ${body.afm})` : ""}${
      body.supervisor ? `, under ${body.supervisor}` : ""
    }, ${period.year === null ? "last 12 months" : period.year}: ${period.from} to ${period.to}.`,
  ];
  if (payments.status === "error") {
    lines.push(`Diavgeia did not answer (${payments.message}).`);
  } else if (!payments.read) {
    lines.push("No finalised payments on Diavgeia in this period.");
  } else {
    lines.push(
      `${payments.read} finalised payments${
        payments.complete
          ? ""
          : ` read of ${payments.total} (Diavgeia has more than the read limit; totals cover those read)`
      }, ${euros(payments.paid)} to ${payments.receivers} receivers. Revoked decisions are left out.`,
      `Largest receivers${payments.complete ? "" : ` among the ${payments.read} payments read`}, each with its largest payment's ΑΔΑ for read_document:`,
      ...payments.top
        .slice(0, 15)
        .map(
          (receiver) =>
            `- ${receiver.name}${
              receiver.person
                ? " (an individual)"
                : receiver.afm
                  ? ` (ΑΦΜ ${receiver.afm})`
                  : ""
            }: ${euros(receiver.amount)} in ${plural(receiver.count, "payment")}${receiver.largestAda ? `, largest ΑΔΑ ${receiver.largestAda}` : ""}`,
        ),
      ...(payments.top.slice(0, 15).some((receiver) => receiver.person)
        ? [
            "Individuals, such as sole traders, are shown without their tax IDs: they are personal data, so do not look them up in other registers or compile what else they received.",
          ]
        : []),
    );
  }
  lines.push("Source: Diavgeia open data.");
  return lines.join("\n");
}

const euroFormat = new Intl.NumberFormat("el-GR", {
  style: "currency",
  currency: "EUR",
});

function euros(amount: number): string {
  return euroFormat.format(amount);
}

function plural(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? "" : "s"}`;
}
