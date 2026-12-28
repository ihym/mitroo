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
import { formatDate, formatEuros, plural } from "./format";
import { MoreRows, NothingFound, PAGE } from "./parts";

export function SectionContent<T>({
  section,
  source,
  children,
}: {
  section: Section<T>;
  /** The register with its article, as in "Η Διαύγεια". */
  source: string;
  children: (data: T) => ReactNode;
}) {
  if (section.status === "error") {
    return (
      <Alert variant="destructive">
        <AlertTitle>{source} δεν απάντησε</AlertTitle>
        <AlertDescription>{section.message}</AlertDescription>
      </Alert>
    );
  }
  return children(section);
}

/** What «Ανακλήθηκε» means, where it shows. */
const REVOKED =
  "ο φορέας απέσυρε την απόφαση, γι' αυτό δεν μετράει στα σύνολα.";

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
        title="Καμία πληρωμή σε αυτή την περίοδο"
        description="Η Διαύγεια δεν έχει αποφάσεις με δικαιούχο αυτή την εταιρεία."
      />
    );
  }
  return (
    <div className="flex flex-col gap-2">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="w-24">Ημερομηνία</TableHead>
            <TableHead>Απόφαση</TableHead>
            <TableHead className="text-right">Ποσό</TableHead>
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
                  {item.revoked && (
                    <Badge variant="destructive" title={REVOKED}>
                      Ανακλήθηκε
                    </Badge>
                  )}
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
      {/* The badge's tooltip never shows on a phone. */}
      {data.items.slice(0, shown).some((item) => item.revoked) && (
        <p className="text-xs text-pretty text-muted-foreground">
          «Ανακλήθηκε»: {REVOKED}
        </p>
      )}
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
        title="Καμία δημόσια σύμβαση σε αυτή την περίοδο"
        description="Το ΚΗΜΔΗΣ δεν έχει συμβάσεις με ανάδοχο αυτή την εταιρεία."
      />
    );
  }
  return (
    <div className="flex flex-col gap-2">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="w-24">Καταχώριση</TableHead>
            <TableHead>Σύμβαση</TableHead>
            <TableHead className="text-right">Χωρίς ΦΠΑ</TableHead>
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
                        <Badge variant="destructive">Ακυρώθηκε</Badge>
                      )}
                      {item.amendment && (
                        <Badge variant="secondary">Τροποποίηση</Badge>
                      )}
                      {item.titledAmendment && (
                        <Badge variant="outline">Τροποποίηση;</Badge>
                      )}
                      {item.joint && (
                        <Badge variant="outline">Από κοινού</Badge>
                      )}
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
              ? `Μαζί με ${plural(data.amendments, "τροποποίηση", "τροποποιήσεις")}.`
              : `${plural(data.amendments, "τροποποίηση δεν εμφανίζεται", "τροποποιήσεις δεν εμφανίζονται")}.`}
            {!amendments &&
              !data.complete &&
              ` Το ΚΗΜΔΗΣ έχει ακόμη ${plural(data.total - data.items.length, "πράξη που δεν διαβάστηκε", "πράξεις που δεν διαβάστηκαν")}.`}
          </span>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setAmendments(!amendments)}
          >
            {amendments ? "Απόκρυψη τροποποιήσεων" : "Εμφάνιση τροποποιήσεων"}
          </Button>
        </div>
      )}
      {(data.amendments > 0 ||
        data.jointValueWithoutVat > 0 ||
        data.titledAmendments.count > 0) && (
        <p className="text-xs text-pretty text-muted-foreground">
          Στα σύνολα κάθε σύμβαση μετράει μία φορά. Οι τροποποιήσεις
          επαναλαμβάνουν την αξία παλαιότερης σύμβασης, οπότε δεν προστίθενται.
          Όσες συμβάσεις υπογράφηκαν από κοινού με άλλους αθροίζονται χωριστά,
          επειδή το ΚΗΜΔΗΣ δίνει μία αξία για όλους τους αναδόχους.
          {data.titledAmendments.count > 0 &&
            ` Όσες έχουν την ένδειξη «Τροποποίηση;» (${formatEuros(data.titledAmendments.valueWithoutVat)}) φαίνονται από τον τίτλο τους να αλλάζουν παλαιότερη σύμβαση, χωρίς να συνδέονται με αυτήν. Μετράνε στα σύνολα, αν και κάποιες απλώς επαναλαμβάνουν παλαιότερη αξία.`}
        </p>
      )}
    </div>
  );
}
