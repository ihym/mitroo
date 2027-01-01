// Searching every kind of decision on Diavgeia, not only payments: by body,
// type, receiver and words, in the subject or in the document itself.

import { isFillerAfm } from "@mitroo/sources/afm";
import {
  diavgeiaDateWindows,
  diavgeiaMoney,
  type DiavgeiaDecision,
  type DiavgeiaDecisionFilters,
} from "@mitroo/sources/diavgeia";
import type { PublicBody } from "../shared/body";
import { PAYMENT_TYPE_ID, type OverviewPeriod } from "../shared/overview";
import { isoDate } from "./periods";
import type { Sources } from "./sources";
import { euros, fold } from "./text";

/** One request each; `page` brings the rest. */
const PAGE_SIZE = 40;
/** Subjects can be whole paragraphs. */
const MAX_TEXT = 220;
const MAX_RECEIVERS = 3;

export interface DecisionFilters {
  body: PublicBody | null;
  /** Diavgeia's codes, checked with `decisionTypes`. */
  types: string[];
  receiverAfm?: string;
  words?: string;
  inText: boolean;
  period: OverviewPeriod;
}

export interface DecisionSearch {
  filters: DecisionFilters;
  total: number;
  page: number;
  decisions: DiavgeiaDecision[];
  labels: Map<string, string>;
  /** Names of the bodies that issued them, by id. */
  bodies: Map<string, string>;
}

/**
 * Codes as Diavgeia writes them, whichever alphabet they were typed in; or
 * the ones it does not have.
 */
export async function decisionTypes(
  sources: Sources,
  asked: string[],
): Promise<{ types: string[] } | { unknown: string[]; known: string[] }> {
  const labels = await sources.decisionTypeLabels();
  const byCode = new Map([...labels.keys()].map((uid) => [fold(uid), uid]));
  const unknown = asked.filter((code) => !byCode.has(fold(code)));
  return unknown.length
    ? { unknown, known: [...labels].map(([uid, label]) => `${uid} ${label}`) }
    : { types: asked.map((code) => byCode.get(fold(code))!) };
}

export async function findDecisions(
  sources: Sources,
  filters: DecisionFilters,
  page: number,
): Promise<DecisionSearch> {
  const asked: DiavgeiaDecisionFilters = {
    organizationUid: filters.body?.uid,
    decisionTypeUids: filters.types,
    receiverAfm: filters.receiverAfm,
    words: filters.words?.split(/\s+/),
    inText: filters.inText,
  };
  // Latest window first. The first page of each counts all of its decisions.
  const windows = diavgeiaDateWindows(
    filters.period.from,
    filters.period.to,
  ).reverse();
  const read = (window: OverviewDates, number: number) =>
    sources.diavgeia.searchDecisions(asked, {
      ...window,
      page: number,
      size: PAGE_SIZE,
    });
  const firsts = [];
  for (const window of windows) firsts.push(await read(window, 0));

  // The windows laid end to end, and the part of them this page shows.
  const decisions: DiavgeiaDecision[] = [];
  const start = (page - 1) * PAGE_SIZE;
  let before = 0;
  for (const [index, first] of firsts.entries()) {
    const from = Math.max(start - before, 0);
    const to = Math.min(start + PAGE_SIZE - before, first.info.total);
    for (
      let number = Math.floor(from / PAGE_SIZE);
      number * PAGE_SIZE < to;
      number++
    ) {
      const { decisions: found } =
        number === 0 ? first : await read(windows[index]!, number);
      decisions.push(
        ...found.slice(
          Math.max(from - number * PAGE_SIZE, 0),
          to - number * PAGE_SIZE,
        ),
      );
    }
    before += first.info.total;
  }
  return {
    filters,
    total: before,
    page,
    decisions,
    // Names help, but the answer is good without them.
    labels: await sources.decisionTypeLabels().catch(() => new Map()),
    bodies: filters.body
      ? new Map([[filters.body.uid, filters.body.name]])
      : new Map(
          (await sources.organizations().catch(() => [])).map((body) => [
            body.uid,
            body.label,
          ]),
        ),
  };
}

type OverviewDates = { from: string; to: string };

export function describeDecisions(search: DecisionSearch): string {
  const { filters, total, page, decisions, labels } = search;
  const { body, types, words, inText, period } = filters;
  const scope = [
    types.length &&
      `of type ${types.map((uid) => `${uid} ${labels.get(uid) ?? ""}`.trim()).join(" or ")}`,
    body && `by ${body.name} (uid ${body.uid})`,
    filters.receiverAfm && `naming ΑΦΜ ${filters.receiverAfm} as receiver`,
    words && `with "${words}" in ${inText ? "the document" : "the subject"}`,
    `issued ${period.from} to ${period.to}`,
  ]
    .filter(Boolean)
    .join(" ");
  if (!total) {
    return `No Diavgeia decisions ${scope}.${
      words && !inText
        ? " Many subjects say little: with inText, Diavgeia looks inside the documents."
        : ""
    }`;
  }
  const pages = Math.ceil(total / PAGE_SIZE);
  // A search of one type can name it once, above.
  const mixed = types.length !== 1;
  return [
    `${total} Diavgeia decision${total === 1 ? "" : "s"} ${scope}.`,
    decisions.length
      ? `Latest published first${pages > 1 ? `, page ${page} of ${pages}` : ""}:`
      : `There is no page ${page}: the last is ${pages}.`,
    ...decisions.map((decision) => {
      const { amount, receivers } = diavgeiaMoney(decision);
      const facts = [
        isoDate(new Date(decision.issueDate)),
        mixed &&
          (labels.get(decision.decisionTypeId) ?? decision.decisionTypeId),
        !body &&
          (search.bodies.get(decision.organizationId) ??
            `uid ${decision.organizationId}`),
        amount !== null && euros(amount),
        receivers.length > 0 &&
          `to ${receivers
            .slice(0, MAX_RECEIVERS)
            .map(({ name, afm }) =>
              [
                name?.replace(/\s+/g, " ").trim(),
                afm && !isFillerAfm(afm) && `(ΑΦΜ ${afm})`,
              ]
                .filter(Boolean)
                .join(" "),
            )
            .join(" and ")}${
            receivers.length > MAX_RECEIVERS
              ? ` and ${receivers.length - MAX_RECEIVERS} more`
              : ""
          }`,
        (decision.status === "REVOKED" ||
          decision.status === "PENDING_REVOCATION") &&
          "REVOKED",
      ].filter(Boolean);
      return `- ${decision.ada}, ${facts.join(", ")}: ${short(decision.subject)}`;
    }),
    pages > page
      ? `${total - page * PAGE_SIZE} more: call again with page ${page + 1}.`
      : null,
    types.length === 1 && types[0] === PAYMENT_TYPE_ID
      ? null
      : `Only type ${PAYMENT_TYPE_ID} is money paid; other types repeat the same amount on its way there, so never add them together.`,
    "Subjects are as the body wrote them. read_document opens a decision by its ΑΔΑ.",
  ]
    .filter(Boolean)
    .join("\n");
}

function short(text: string): string {
  const line = text.replace(/\s+/g, " ").trim();
  return line.length > MAX_TEXT ? `${line.slice(0, MAX_TEXT)}…` : line;
}
