// Reduces company overviews to the figures worth setting side by side.

import type { CompanyComparison, ComparedCompany } from "../shared/compare";
import { PAYMENT_TYPE_ID, type CompanyOverview } from "../shared/overview";
import { athensTime, RETRY } from "./overview";

/** Enough to read across in a chat-sized table. */
export const MAX_COMPARED = 4;

export function comparedCompany(overview: CompanyOverview): ComparedCompany {
  const { register, contracts, payments } = overview;
  return {
    afm: overview.afm,
    name: overview.name,
    errors: [register, contracts, payments].flatMap((section) =>
      section.status === "error" ? [section.message] : [],
    ),
    register:
      register.status === "found"
        ? {
            legalType: register.company.legalType,
            status: register.company.status,
            incorporationDate: register.company.incorporationDate,
          }
        : null,
    contracts:
      contracts.status === "ok"
        ? {
            count: contracts.contracts,
            valueWithoutVat: contracts.valueWithoutVat,
            topAuthority: largest(
              contracts.items
                .filter(
                  (item) =>
                    !item.cancelled && !item.amendment && item.authority,
                )
                .map((item) => [item.authority!, item.amountWithoutVat ?? 0]),
            ),
            complete: contracts.complete,
          }
        : null,
    payments:
      payments.status === "ok"
        ? {
            paid: payments.paid,
            count:
              payments.byType.find((type) => type.typeId === PAYMENT_TYPE_ID)
                ?.count ?? 0,
            decisions: payments.total,
            revoked: payments.revoked,
            topPayer: payments.topPayers[0]
              ? {
                  name: payments.topPayers[0].name,
                  amount: payments.topPayers[0].amount,
                }
              : null,
            complete: payments.complete,
          }
        : null,
  };
}

/** The name with the largest sum, from (name, amount) pairs. */
function largest(
  entries: [string, number][],
): { name: string; value: number } | null {
  const sums = new Map<string, number>();
  for (const [name, amount] of entries) {
    sums.set(name, (sums.get(name) ?? 0) + amount);
  }
  const [top] = [...sums].sort((a, b) => b[1] - a[1]);
  return top ? { name: top[0], value: top[1] } : null;
}

export function describeComparison(comparison: CompanyComparison): string {
  const { period } = comparison;
  const lines = [
    `Comparison, ${period.year === null ? "last 12 months" : period.year}: ${period.from} to ${period.to}. Data as of ${athensTime(comparison.asOf)} (Athens time).`,
  ];
  for (const company of comparison.companies) {
    const parts = [
      company.register
        ? [company.register.legalType, company.register.status]
            .filter(Boolean)
            .join(", ") || "in GEMI"
        : company.errors.some((error) => error.startsWith("GEMI"))
          ? "GEMI did not answer"
          : "not in GEMI, or GEMI not connected",
      company.contracts
        ? `${company.contracts.count} KIMDIS contracts, ${euros(company.contracts.valueWithoutVat)} before VAT signed alone${
            company.contracts.topAuthority
              ? `, mostly with ${company.contracts.topAuthority.name}`
              : ""
          }${company.contracts.complete ? "" : " among the contracts read, so a lower bound"}`
        : "KIMDIS did not answer",
      company.payments
        ? `${euros(company.payments.paid)} in ${company.payments.count} finalised Diavgeia payments${
            company.payments.topPayer
              ? `, largest payer ${company.payments.topPayer.name}`
              : ""
          }${
            // A large receiver's count is the read limit, not its payments,
            // so counts alike across companies say nothing about who has more.
            company.payments.complete
              ? ""
              : ` among the decisions read, a lower bound that cannot be ranked against others`
          }`
        : "Diavgeia did not answer",
    ];
    if (company.errors.length)
      parts.push(`errors: ${company.errors.join(", ")}`);
    lines.push(
      `- ${company.name ?? "Unknown name"} (ΑΦΜ ${company.afm}): ${parts.join("; ")}.`,
    );
  }
  if (comparison.companies.some((company) => company.errors.length)) {
    lines.push(RETRY);
  }
  lines.push(
    "Contracts count each once: amendments are left out, since KIMDIS restates a contract's value in each, and contracts signed with other contractors count but add no value. Payments count only each company's share of finalised payments (Β.2.2); revoked decisions and cancelled contracts are left out. Sources: GEMI (ODC-BY 1.0), KIMDIS and Diavgeia open data.",
  );
  return lines.join("\n");
}

const euroFormat = new Intl.NumberFormat("el-GR", {
  style: "currency",
  currency: "EUR",
});

function euros(amount: number): string {
  return euroFormat.format(amount);
}
