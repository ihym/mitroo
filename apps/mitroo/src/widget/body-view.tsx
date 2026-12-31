import type { App } from "@modelcontextprotocol/ext-apps";
import type { CallToolResult } from "@modelcontextprotocol/client";
import { useState } from "react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { BodyOverview } from "@/shared/body";
import { formatDate, formatEuros, formatEurosShort, plural } from "./format";
import { DataAge, MoreRows, NothingFound, PAGE } from "./parts";

export function BodyView({
  app,
  overview,
  onResult,
  onOpen,
}: {
  app: App;
  overview: BodyOverview;
  onResult: (result: CallToolResult) => void;
  /** Opens a receiver's company overview. */
  onOpen: (afm: string) => void;
}) {
  const [shown, setShown] = useState(PAGE);
  const [pending, setPending] = useState(false);
  const { body, period, payments } = overview;

  async function refresh() {
    setPending(true);
    try {
      const result = await app.callServerTool({
        name: "public_body",
        arguments: {
          uid: body.uid,
          ...(period.year === null ? {} : { year: period.year }),
          refresh: true,
        },
      });
      onResult(result);
      if (!result.isError) {
        void app.updateModelContext({ content: result.content });
      }
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <header className="flex flex-col gap-1">
        <h1 className="text-lg leading-tight font-semibold text-balance">
          {body.name}
        </h1>
        <p className="text-sm text-muted-foreground tabular-nums">
          {[body.afm && `ΑΦΜ ${body.afm}`, body.supervisor]
            .filter(Boolean)
            .join(" · ")}
        </p>
        <div className="flex flex-wrap gap-1.5">
          <Badge variant="outline">
            {period.year === null ? "Τελευταίοι 12 μήνες" : period.year}
          </Badge>
        </div>
      </header>

      {payments.status === "error" ? (
        <Alert variant="destructive">
          <AlertTitle>Η Διαύγεια δεν απάντησε</AlertTitle>
          <AlertDescription>{payments.message}</AlertDescription>
        </Alert>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-3">
            <Stat
              label="Πλήρωσε"
              value={formatEurosShort(payments.paid)}
              full={formatEuros(payments.paid)}
            />
            <Stat
              label="Οριστικοποιημένες πληρωμές"
              value={payments.read.toLocaleString("el-GR")}
            />
            <Stat
              label="Δικαιούχοι"
              value={payments.receivers.toLocaleString("el-GR")}
            />
          </div>
          {payments.withoutAmount > 0 && (
            <p className="text-sm text-pretty text-muted-foreground">
              {payments.withoutAmount === 1
                ? "1 πληρωμή δεν αναφέρει"
                : `${payments.withoutAmount.toLocaleString("el-GR")} πληρωμές δεν αναφέρουν`}{" "}
              δικαιούχο ή ποσό στη Διαύγεια, οπότε το σύνολο είναι μεγαλύτερο.
            </p>
          )}
          {payments.top.length ? (
            <div className="flex flex-col gap-2">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Δικαιούχος</TableHead>
                    <TableHead className="text-right">Πληρωμές</TableHead>
                    <TableHead className="text-right">Ποσό</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {payments.top.slice(0, shown).map((receiver) => (
                    <TableRow key={receiver.afm ?? receiver.name}>
                      <TableCell className="whitespace-normal">
                        <div className="flex flex-col gap-0.5">
                          {receiver.afm ? (
                            <Button
                              variant="link"
                              className="h-auto justify-start p-0 text-left whitespace-normal"
                              onClick={() =>
                                receiver.afm && onOpen(receiver.afm)
                              }
                            >
                              {receiver.name}
                            </Button>
                          ) : (
                            <span>{receiver.name}</span>
                          )}
                          {receiver.person ? (
                            <span className="text-xs text-muted-foreground">
                              Φυσικό πρόσωπο
                            </span>
                          ) : (
                            receiver.afm && (
                              <span className="text-xs text-muted-foreground tabular-nums">
                                ΑΦΜ {receiver.afm}
                              </span>
                            )
                          )}
                        </div>
                      </TableCell>
                      <TableCell className="text-right align-top tabular-nums">
                        {receiver.count.toLocaleString("el-GR")}
                      </TableCell>
                      <TableCell className="text-right align-top tabular-nums">
                        {formatEuros(receiver.amount)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              <MoreRows
                shown={shown}
                read={payments.top.length}
                total={payments.top.length}
                onMore={() => setShown(shown + PAGE)}
              />
            </div>
          ) : (
            <NothingFound
              title="Καμία οριστικοποιημένη πληρωμή σε αυτή την περίοδο"
              description="Η Διαύγεια δεν έχει αποφάσεις πληρωμής αυτού του φορέα για αυτές τις ημερομηνίες."
            />
          )}
        </>
      )}

      <footer className="flex flex-col gap-2 text-xs text-muted-foreground">
        <DataAge
          asOf={overview.asOf}
          pending={pending}
          onRefresh={() => void refresh()}
        />
        <p className="text-pretty">
          {formatDate(period.from)} έως {formatDate(period.to)}.
          Οριστικοποιημένες πληρωμές (τύπος Β.2.2 στη Διαύγεια), χωρίς τις
          αποφάσεις που ανακλήθηκαν
          {payments.status === "ok" && !payments.complete
            ? `. Διαβάστηκαν ${payments.read.toLocaleString("el-GR")} από ${plural(payments.total, "πληρωμή", "πληρωμές")} και τα σύνολα αφορούν μόνο αυτές`
            : ""}
          . Πηγή: ανοιχτά δεδομένα της Διαύγειας.
        </p>
      </footer>
    </div>
  );
}

function Stat({
  label,
  value,
  full,
}: {
  label: string;
  value: string;
  /** The value in full, on hover, when `value` shortens it. */
  full?: string;
}) {
  return (
    <Card size="sm">
      <CardHeader>
        <CardDescription>{label}</CardDescription>
        <CardTitle className="tabular-nums" title={full}>
          {value}
        </CardTitle>
      </CardHeader>
      <CardContent />
    </Card>
  );
}
