// Whether ΑΑΔΕ lists a company among legal entities with large overdue
// debts. The wording matters as much as the lookup: a company can owe money
// and not be listed, and a listed debt can have been paid since.

import type { DebtsSection } from "../shared/overview";
import { describeError } from "./errors";
import type { Sources } from "./sources";

/**
 * How long an overview waits for the list, 7 MB that took 2 seconds (checked
 * 22 December 2026). Past that the download goes on for the next call.
 */
const DEADLINE_MS = 20_000;

/**
 * Tax IDs given to legal entities. Of the 18.761 on the list of June 2025,
 * all but 25 start with 08, 09, 8 or 9; those 25, mostly foreign companies,
 * start with 5.
 */
const LEGAL_ENTITY = /^(0[89]|[589])/;

export async function loadDebts(
  sources: Pick<Sources, "debtors">,
  afm: string,
  deadlineMs = DEADLINE_MS,
): Promise<DebtsSection> {
  if (!LEGAL_ENTITY.test(afm)) return { status: "individual" };
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () =>
        reject(
          new Error(`ΑΑΔΕ did not answer within ${deadlineMs / 1000} seconds`),
        ),
      deadlineMs,
    );
  });
  try {
    const { asOf, page, debtors } = await Promise.race([
      sources.debtors(),
      late,
    ]);
    const debtor = debtors.get(afm);
    return debtor
      ? { status: "listed", asOf, url: page, ...debtor }
      : { status: "not-listed", asOf, url: page };
  } catch (error) {
    return { status: "error", message: describeError(error) };
  } finally {
    clearTimeout(timer);
  }
}

const LIST =
  "ΑΑΔΕ's list of legal entities with debts over 150.000 € to the State or e-ΕΦΚΑ, overdue for more than a year";
const LEFT_OUT =
  "smaller or newer debts, and those under a payment arrangement, are not published";

export function describeDebts(debts: DebtsSection): string[] {
  switch (debts.status) {
    case "error":
      return [`ΑΑΔΕ list of debtors: lookup failed (${debts.message}).`];
    case "individual":
      return [
        "ΑΑΔΕ list of debtors: not checked. This tax ID is a natural person's, such as a sole trader, and mitroo reads only the list of legal entities.",
      ];
    case "not-listed":
      return [
        `Published debts: not on ${LIST}, with figures of ${debts.asOf}. This does not mean it has no debts: ${LEFT_OUT}.`,
      ];
    case "listed": {
      const { state, efka } = debts;
      return [
        `Published debts: on ${LIST}, as "${debts.name}", with figures of ${debts.asOf}. They may have been paid or arranged since. Source: ΑΑΔΕ, ${debts.url}`,
        state
          ? `- To the State: ${euros(state.total)} in all (${parts([
              ["tax", state.tax],
              ["customs", state.customs],
              [
                "surcharges and other amounts collected with them",
                state.surcharges,
              ],
            ])})`
          : `- To the State: none published (${LEFT_OUT})`,
        efka
          ? `- To e-ΕΦΚΑ (social security): ${euros(efka.total)} in all (${parts(
              [
                ["base debt", efka.base],
                [
                  "surcharges and other amounts collected with it",
                  efka.surcharges,
                ],
              ],
            )})`
          : `- To e-ΕΦΚΑ (social security): none published (${LEFT_OUT})`,
      ];
    }
  }
}

/** The amounts ΑΑΔΕ gives, each with its label; "-" ones are left out. */
function parts(amounts: [label: string, amount: number | null][]): string {
  return amounts
    .filter(([, amount]) => amount !== null)
    .map(([label, amount]) => `${label} ${euros(amount ?? 0)}`)
    .join(", ");
}

const euroFormat = new Intl.NumberFormat("el-GR", {
  style: "currency",
  currency: "EUR",
});

function euros(amount: number): string {
  return euroFormat.format(amount);
}
