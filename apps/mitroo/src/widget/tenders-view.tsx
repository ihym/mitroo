import type { App } from "@modelcontextprotocol/ext-apps";
import type { CallToolResult } from "@modelcontextprotocol/client";
import { useState } from "react";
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
import type { TenderSearch } from "@/shared/tenders";
import { formatDate, formatDateTime, formatEuros, plural } from "./format";
import { DataAge, MoreRows, NothingFound, PAGE } from "./parts";

const KIMDIS_ATTACHMENT =
  "https://cerpp.eprocurement.gov.gr/khmdhs-opendata/notice/attachment/";

export function TendersView({
  app,
  search,
  onResult,
}: {
  app: App;
  search: TenderSearch;
  onResult: (result: CallToolResult) => void;
}) {
  const [shown, setShown] = useState(PAGE);
  const [pending, setPending] = useState(false);
  // Direct awards are most notices and may be closed to all but invited
  // firms, so someone looking to bid can set them aside.
  const [openOnly, setOpenOnly] = useState(false);
  const restricted = search.items.filter((item) => item.restricted).length;
  const items = openOnly
    ? search.items.filter((item) => !item.restricted)
    : search.items;
  const { filters } = search;
  // Read once per render; the widget re-renders when a new result arrives.
  const [now] = useState(() => Date.now());

  async function refresh() {
    setPending(true);
    try {
      const result = await app.callServerTool({
        name: "open_tenders",
        arguments: {
          ...(filters.keywords && { keywords: filters.keywords }),
          ...(filters.cpv.length && { cpv: filters.cpv }),
          ...(filters.region && { region: filters.region }),
          ...(filters.minValue !== null && { minValue: filters.minValue }),
          ...(filters.maxValue !== null && { maxValue: filters.maxValue }),
          closingWithinDays: filters.closingWithinDays,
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
      <header className="flex flex-col gap-2">
        <h1 className="text-lg leading-tight font-semibold text-balance">
          Ανοιχτοί διαγωνισμοί
        </h1>
        <div className="flex flex-wrap gap-1.5">
          {filters.keywords && (
            <Badge variant="secondary">«{filters.keywords}»</Badge>
          )}
          {filters.cpv.map((code) => (
            <Badge key={code} variant="outline">
              CPV {code}
            </Badge>
          ))}
          {filters.region && <Badge variant="outline">{filters.region}</Badge>}
          <Badge variant="outline">
            Λήγουν έως {formatDate(filters.closingBy)}
          </Badge>
        </div>
        {restricted > 0 && restricted < search.items.length && (
          <div>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setOpenOnly(!openOnly)}
            >
              {openOnly ? "Εμφάνιση" : "Απόκρυψη"}{" "}
              {plural(restricted, "απευθείας ανάθεσης", "απευθείας αναθέσεων")}
            </Button>
          </div>
        )}
      </header>

      {search.items.length ? (
        <div className="flex flex-col gap-2">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="sm:w-32">Λήξη</TableHead>
                <TableHead>Διαγωνισμός</TableHead>
                {/* On a phone the value goes under the title. */}
                <TableHead className="hidden text-right sm:table-cell">
                  Χωρίς ΦΠΑ
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.slice(0, shown).map((item) => (
                <TableRow key={item.referenceNumber}>
                  <TableCell className="align-top whitespace-normal sm:whitespace-nowrap">
                    <div className="flex flex-col gap-0.5 tabular-nums">
                      <span>{formatDateTime(item.deadline)}</span>
                      <span className="text-xs text-muted-foreground">
                        {daysLeft(item.deadline, now)}
                      </span>
                    </div>
                  </TableCell>
                  <TableCell className="align-top whitespace-normal">
                    <div className="flex flex-col gap-0.5">
                      <Button
                        variant="link"
                        className="h-auto justify-start p-0 text-left whitespace-normal"
                        onClick={() =>
                          void app.openLink({
                            url: `${KIMDIS_ATTACHMENT}${encodeURIComponent(item.referenceNumber)}`,
                          })
                        }
                      >
                        {item.title}
                      </Button>
                      <span className="text-xs text-muted-foreground">
                        {[item.authority, item.region, item.procedure]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                      {item.valueWithoutVat !== null && (
                        <span className="tabular-nums sm:hidden">
                          {formatEuros(item.valueWithoutVat)} χωρίς ΦΠΑ
                        </span>
                      )}
                      {(item.restricted || item.alsoFiledAs.length > 0) && (
                        <div className="flex flex-wrap gap-1">
                          {item.restricted && (
                            <Badge variant="secondary">
                              Μόνο με πρόσκληση;
                            </Badge>
                          )}
                          {item.alsoFiledAs.length > 0 && (
                            <Badge variant="outline">
                              Καταχωρίστηκε {item.alsoFiledAs.length + 1} φορές
                            </Badge>
                          )}
                        </div>
                      )}
                    </div>
                  </TableCell>
                  <TableCell className="hidden text-right align-top tabular-nums sm:table-cell">
                    {item.valueWithoutVat === null
                      ? "—"
                      : formatEuros(item.valueWithoutVat)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <MoreRows
            shown={shown}
            read={items.length}
            total={items.length}
            onMore={() => setShown(shown + PAGE)}
          />
        </div>
      ) : (
        <NothingFound
          title="Δεν βρέθηκε ανοιχτός διαγωνισμός"
          description="Δοκιμάστε μικρότερο μέρος της λέξης, άλλη περιφέρεια ή πιο μακρινή ημερομηνία λήξης."
        />
      )}

      <footer className="flex flex-col gap-2 text-xs text-muted-foreground">
        <DataAge
          asOf={search.asOf}
          pending={pending}
          onRefresh={() => void refresh()}
        />
        <p className="text-pretty">
          Πηγή: ανοιχτά δεδομένα του ΚΗΜΔΗΣ.{" "}
          {!search.complete &&
            `Το ΚΗΜΔΗΣ βρήκε ${plural(search.total, "προκήρυξη", "προκηρύξεις")} και διαβάστηκαν μόνο οι ${search.readLimit.toLocaleString("el-GR")} πιο πρόσφατες${search.filters.region ? ", πριν εφαρμοστεί η περιφέρεια" : ""}. Για πλήρη λίστα, περιορίστε την αναζήτηση με κωδικούς CPV, μεγαλύτερη λέξη ή λιγότερες ημέρες. `}
          Όποιος διαγωνισμός καταχωρίστηκε πολλές φορές εμφανίζεται μία. Στις
          απευθείας αναθέσεις μπορεί να δέχονται προσφορές μόνο από όσους κάλεσε
          ο φορέας. Οι ώρες είναι ώρες Αθήνας.
        </p>
      </footer>
    </div>
  );
}

function daysLeft(deadline: string, now: number): string {
  const days = Math.floor((Date.parse(deadline) - now) / 86_400_000);
  if (days < 1) return "λιγότερο από 1 ημέρα";
  return `σε ${plural(days, "ημέρα", "ημέρες")}`;
}
