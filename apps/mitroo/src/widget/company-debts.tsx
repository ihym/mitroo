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
          Στη λίστα της ΑΑΔΕ με μεγάλες ληξιπρόθεσμες οφειλές,{" "}
          {formatDate(debts.asOf)}
        </AlertTitle>
        <AlertDescription className="flex flex-col items-start gap-2">
          <dl className="flex flex-col gap-2 tabular-nums">
            {state && (
              <Debt
                creditor="Οφειλές προς το Δημόσιο"
                total={state.total}
                parts={[
                  ["Φόροι", state.tax],
                  ["Τελωνεία", state.customs],
                  ["Προσαυξήσεις", state.surcharges],
                ]}
              />
            )}
            {efka && (
              <Debt
                creditor="Οφειλές προς τον e-ΕΦΚΑ"
                total={efka.total}
                parts={[
                  ["Κύρια οφειλή", efka.base],
                  ["Προσαυξήσεις", efka.surcharges],
                ]}
              />
            )}
          </dl>
          <p>
            Η ΑΑΔΕ δημοσιεύει οφειλές άνω των 150.000&nbsp;€, ληξιπρόθεσμες για
            πάνω από έναν χρόνο. Στο μεταξύ μπορεί να έχουν εξοφληθεί ή
            ρυθμιστεί. <Source app={app} url={debts.url} />
          </p>
        </AlertDescription>
      </Alert>
    );
  }
  return (
    <p className="text-xs text-pretty text-muted-foreground tabular-nums">
      {debts.status === "not-listed" ? (
        <>
          Δεν είναι στη λίστα της ΑΑΔΕ με οφειλές άνω των 150.000&nbsp;€,{" "}
          {formatDate(debts.asOf)}. Μικρότερες, νεότερες και ρυθμισμένες οφειλές
          δεν δημοσιεύονται. <Source app={app} url={debts.url} />
        </>
      ) : debts.status === "individual" ? (
        "Οι δημοσιευμένες οφειλές δεν ελέγχθηκαν: η ΑΑΔΕ έχει χωριστή λίστα για τα φυσικά πρόσωπα και το mitroo διαβάζει μόνο των εταιρειών."
      ) : (
        `Οι δημοσιευμένες οφειλές δεν ελέγχθηκαν: ${debts.message}.`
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
      Δείτε τη λίστα της ΑΑΔΕ
    </Button>
  );
}
