// The public-money tabs of the company view: payments received (Diavgeia)
// and contracts signed (KIMDIS).

import { cn } from "cn";
import { useState, type ReactNode } from "react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  diavgeiaDecisionUrl,
  kimdisContractUrl,
  type ContractsData,
  type PaymentsData,
  type Section,
} from "@/shared/overview";
import { formatDate, formatEuros } from "./format";
import { MoreRows, NothingFound, PAGE } from "./parts";

export function SectionContent<T>({
  section,
  source,
  children,
}: {
  section: Section<T>;
  source: string;
  children: (data: T) => ReactNode;
}) {
  if (section.status === "error") {
    return (
      <Alert variant="destructive">
        <AlertTitle>{source} did not answer</AlertTitle>
        <AlertDescription>{section.message}</AlertDescription>
      </Alert>
    );
  }
  return children(section);
}

export function PaymentsTable({
  data,
  onOpen,
}: {
  data: PaymentsData;
  onOpen: (url: string) => void;
}) {
  const [shown, setShown] = useState(PAGE);
  if (!data.items.length) {
    return (
      <NothingFound
        title="No payments in this period"
        description="Diavgeia has no decisions naming this company as receiver."
      />
    );
  }
  return (
    <div className="flex flex-col gap-2">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="w-24">Date</TableHead>
            <TableHead>Decision</TableHead>
            <TableHead className="text-right">Amount</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {data.items.slice(0, shown).map((item) => (
            <TableRow key={item.ada}>
              <TableCell className="align-top tabular-nums">
                {formatDate(item.issueDate)}
              </TableCell>
              <TableCell className="whitespace-normal">
                <div className="flex flex-col gap-0.5">
                  <Button
                    variant="link"
                    className="h-auto justify-start p-0 text-left whitespace-normal"
                    onClick={() => onOpen(diavgeiaDecisionUrl(item.ada))}
                  >
                    {item.subject}
                  </Button>
                  <span className="text-xs text-muted-foreground">
                    {[item.payer, item.typeLabel].filter(Boolean).join(" · ")}
                  </span>
                  {item.revoked && <Badge variant="destructive">Revoked</Badge>}
                </div>
              </TableCell>
              <TableCell className="text-right align-top tabular-nums">
                {item.amount === null ? "—" : formatEuros(item.amount)}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <MoreRows
        shown={shown}
        read={data.items.length}
        total={data.total}
        onMore={() => setShown(shown + PAGE)}
      />
    </div>
  );
}

export function ContractsTable({
  data,
  onOpen,
}: {
  data: ContractsData;
  onOpen: (url: string) => void;
}) {
  const [shown, setShown] = useState(PAGE);
  // Amendments restate earlier contracts; they crowd the list (195 of
  // OTE's 439 acts in a year), so they wait until asked for.
  const [amendments, setAmendments] = useState(data.contracts === 0);
  const items = amendments
    ? data.items
    : data.items.filter((item) => !item.amendment);
  if (!data.items.length) {
    return (
      <NothingFound
        title="No public contracts in this period"
        description="KIMDIS has no contracts with this company as contractor."
      />
    );
  }
  return (
    <div className="flex flex-col gap-2">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="w-24">Filed</TableHead>
            <TableHead>Contract</TableHead>
            <TableHead className="text-right">Before VAT</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {items.slice(0, shown).map((item) => (
            <TableRow key={item.referenceNumber}>
              <TableCell className="align-top tabular-nums">
                {item.filedDate ? formatDate(item.filedDate) : "—"}
              </TableCell>
              <TableCell className="whitespace-normal">
                <div className="flex flex-col gap-0.5">
                  <Button
                    variant="link"
                    className="h-auto justify-start p-0 text-left whitespace-normal"
                    onClick={() =>
                      onOpen(kimdisContractUrl(item.referenceNumber))
                    }
                  >
                    {item.title ?? item.referenceNumber}
                  </Button>
                  <span className="text-xs text-muted-foreground">
                    {[item.authority, item.procedure]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                  {(item.cancelled ||
                    item.amendment ||
                    item.titledAmendment ||
                    item.joint) && (
                    <div className="flex flex-wrap gap-1">
                      {item.cancelled && (
                        <Badge variant="destructive">Cancelled</Badge>
                      )}
                      {item.amendment && (
                        <Badge variant="secondary">Amendment</Badge>
                      )}
                      {item.titledAmendment && (
                        <Badge variant="outline">Amendment?</Badge>
                      )}
                      {item.joint && <Badge variant="outline">Joint</Badge>}
                    </div>
                  )}
                </div>
              </TableCell>
              <TableCell
                className={cn(
                  "text-right align-top tabular-nums",
                  (item.amendment || item.cancelled) && "text-muted-foreground",
                )}
              >
                {item.amountWithoutVat === null
                  ? "—"
                  : formatEuros(item.amountWithoutVat)}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <MoreRows
        shown={shown}
        read={items.length}
        total={amendments ? data.total : items.length}
        onMore={() => setShown(shown + PAGE)}
      />
      {data.amendments > 0 && (
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <span>
            {amendments
              ? `Including ${data.amendments.toLocaleString("el-GR")} amendments.`
              : `${data.amendments.toLocaleString("el-GR")} amendments hidden.`}
            {!amendments &&
              !data.complete &&
              ` KIMDIS has ${(data.total - data.items.length).toLocaleString("el-GR")} more acts that were not read.`}
          </span>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setAmendments(!amendments)}
          >
            {amendments ? "Hide amendments" : "Show amendments"}
          </Button>
        </div>
      )}
      {(data.amendments > 0 ||
        data.jointValueWithoutVat > 0 ||
        data.titledAmendments.count > 0) && (
        <p className="text-xs text-pretty text-muted-foreground">
          Totals count each contract once. Amendments restate an earlier
          contract&apos;s value, so they are listed but not added; contracts
          signed jointly with others count apart, as KIMDIS gives one value for
          all the contractors.
          {data.titledAmendments.count > 0 &&
            ` Those marked "Amendment?" (${formatEuros(data.titledAmendments.valueWithoutVat)}) are titled as changes to earlier contracts but not linked to them; they are counted, though some only restate an earlier value.`}
        </p>
      )}
    </div>
  );
}
