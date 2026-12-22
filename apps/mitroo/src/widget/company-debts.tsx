// What ΑΑΔΕ publishes of the company's overdue debts: a notice with the
// amounts when it is listed, and one quiet line when it is not.

import type { App } from "@modelcontextprotocol/ext-apps";
import { LandmarkIcon } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import type { DebtsSection } from "@/shared/overview";
import { formatDate, formatEuros } from "./format";

export function PublishedDebts({
  app,
  debts,
}: {
  app: App;
  debts: DebtsSection;
}) {
  if (debts.status === "listed") {
    const { state, efka } = debts;
    return (
      <Alert>
        <LandmarkIcon />
        <AlertTitle>
          On ΑΑΔΕ's list of large overdue debts, {formatDate(debts.asOf)}
        </AlertTitle>
        <AlertDescription className="flex flex-col items-start gap-2">
          <dl className="flex flex-col gap-2 tabular-nums">
            {state && (
              <Debt
                creditor="Owed to the State"
                total={state.total}
                parts={[
                  ["Tax", state.tax],
                  ["Customs", state.customs],
                  ["Surcharges", state.surcharges],
                ]}
              />
            )}
            {efka && (
              <Debt
                creditor="Owed to e-ΕΦΚΑ"
                total={efka.total}
                parts={[
                  ["Base debt", efka.base],
                  ["Surcharges", efka.surcharges],
                ]}
              />
            )}
          </dl>
          <p>
            ΑΑΔΕ publishes debts over 150.000&nbsp;€ overdue for more than a
            year. These may have been paid or arranged since.{" "}
            <Source app={app} url={debts.url} />
          </p>
        </AlertDescription>
      </Alert>
    );
  }
  return (
    <p className="text-xs text-pretty text-muted-foreground tabular-nums">
      {debts.status === "not-listed" ? (
        <>
          Not on ΑΑΔΕ's list of debts over 150.000&nbsp;€,{" "}
          {formatDate(debts.asOf)}. Smaller, newer and arranged debts are not
          published. <Source app={app} url={debts.url} />
        </>
      ) : debts.status === "individual" ? (
        "Published debts not checked: ΑΑΔΕ lists individuals apart, and mitroo reads only its list of companies."
      ) : (
        `Published debts not checked: ${debts.message}.`
      )}
    </p>
  );
}

function Debt({
  creditor,
  total,
  parts,
}: {
  creditor: string;
  total: number;
  parts: [label: string, amount: number | null][];
}) {
  return (
    <div>
      <dt>{creditor}</dt>
      <dd className="font-medium text-foreground">{formatEuros(total)}</dd>
      <dd className="text-xs">
        {parts
          .filter(([, amount]) => amount !== null)
          .map(([label, amount]) => `${label} ${formatEuros(amount ?? 0)}`)
          .join(" · ")}
      </dd>
    </div>
  );
}

function Source({ app, url }: { app: App; url: string }) {
  return (
    <Button
      variant="link"
      size="xs"
      className="h-auto p-0"
      onClick={() => void app.openLink({ url })}
    >
      See ΑΑΔΕ's list
    </Button>
  );
}
