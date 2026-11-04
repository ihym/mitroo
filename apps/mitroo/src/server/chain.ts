// One procurement from start to end, as KIMDIS links its acts: the request
// for funds, the tender notice, the award, the contract and its amendments,
// and the payment orders.

import type { KimdisAct, KimdisChain } from "@mitroo/sources/kimdis";
import { describeError } from "./overview";
import type { Sources } from "./sources";

/** A procurement rarely has more; the rest are named but not looked up. */
const MAX_ACTS = 20;

const STEPS: { key: keyof KimdisChain; label: string }[] = [
  { key: "requests", label: "Request" },
  { key: "approvedRequests", label: "Approved request" },
  { key: "notices", label: "Tender notice" },
  { key: "auctions", label: "Award" },
  { key: "contracts", label: "Contract" },
  { key: "payments", label: "Payment order" },
];

interface Step {
  label: string;
  referenceNumber: string;
  act: KimdisAct | null;
}

export async function describeChain(
  sources: Sources,
  referenceNumber: string,
): Promise<string> {
  let chain: KimdisChain | null;
  try {
    chain = await sources.kimdis.getChain(referenceNumber);
  } catch (error) {
    // KIMDIS answers 500 for some acts, often amendments.
    return `KIMDIS could not link the acts of ${referenceNumber} (${describeError(error)}). Try the contract or notice it belongs to, or read its own document with read_document.`;
  }
  if (!chain) return `KIMDIS has no act ${referenceNumber}.`;

  const named = STEPS.flatMap(({ key, label }) =>
    (chain[key] ?? []).map((reference) => ({
      // A trailing "*" marks an amendment, such as a contract modification.
      label: reference.endsWith("*") ? `${label} amendment` : label,
      referenceNumber: reference.replace(/\*$/, ""),
    })),
  );
  const steps: Step[] = await Promise.all(
    named.slice(0, MAX_ACTS).map(async (step) => ({
      ...step,
      act: await sources.kimdis.getAct(step.referenceNumber).catch(() => null),
    })),
  );
  steps.sort((a, b) =>
    (a.act?.submissionDate ?? "9999").localeCompare(
      b.act?.submissionDate ?? "9999",
    ),
  );

  const authority = steps.find((step) => step.act?.organization)?.act
    ?.organization?.value;
  const lines = [
    `The procurement that ${referenceNumber} belongs to${authority ? `, run by ${authority}` : ""}, act by act:`,
    ...steps.map(describeStep),
  ];
  if (named.length > MAX_ACTS) {
    lines.push(
      `…and ${named.length - MAX_ACTS} more acts: ${named
        .slice(MAX_ACTS)
        .map((step) => step.referenceNumber)
        .join(", ")}.`,
    );
  }
  if (!chain.payments?.length) {
    lines.push("No payment orders are linked in KIMDIS yet.");
  }
  lines.push(
    "Amounts are before VAT. Read any act's document with read_document and its ΑΔΑΜ. Source: KIMDIS open data.",
  );
  return lines.join("\n");
}

function describeStep({ label, referenceNumber, act }: Step): string {
  if (!act) return `- ${label} ${referenceNumber} (details unavailable)`;
  const contractors = (
    act.contractingDataDetails?.contractingMembersDataList ?? []
  )
    .map((member) =>
      member.name
        ? `${member.name}${member.vatNumber ? ` (ΑΦΜ ${member.vatNumber})` : ""}`
        : null,
    )
    .filter(Boolean);
  const facts = [
    act.totalCostWithoutVAT != null && euros(act.totalCostWithoutVAT),
    contractors.length && `with ${contractors.join(", ")}`,
    (act.cancelled || act.revoked) && "cancelled",
  ].filter(Boolean);
  return `- ${act.submissionDate?.slice(0, 10) ?? "undated"} ${label} ${referenceNumber}: ${act.title?.trim() ?? "untitled"}${
    facts.length ? ` (${facts.join(", ")})` : ""
  }`;
}

const euroFormat = new Intl.NumberFormat("el-GR", {
  style: "currency",
  currency: "EUR",
});

function euros(amount: number): string {
  return euroFormat.format(amount);
}
