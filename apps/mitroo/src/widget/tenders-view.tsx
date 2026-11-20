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
import { formatDate, formatDateTime, formatEuros } from "./format";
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
          Open tenders
        </h1>
        <div className="flex flex-wrap gap-1.5">
          {filters.keywords && (
            <Badge variant="secondary">“{filters.keywords}”</Badge>
          )}
          {filters.cpv.map((code) => (
            <Badge key={code} variant="outline">
              CPV {code}
            </Badge>
          ))}
          {filters.region && <Badge variant="outline">{filters.region}</Badge>}
          <Badge variant="outline">
            Closing by {formatDate(filters.closingBy)}
          </Badge>
        </div>
        {restricted > 0 && restricted < search.items.length && (
          <div>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setOpenOnly(!openOnly)}
            >
              {openOnly
                ? `Show ${restricted} direct awards`
                : `Hide ${restricted} direct awards`}
            </Button>
          </div>
        )}
      </header>

      {search.items.length ? (
        <div className="flex flex-col gap-2">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-32">Closes</TableHead>
                <TableHead>Tender</TableHead>
                <TableHead className="text-right">Before VAT</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.slice(0, shown).map((item) => (
                <TableRow key={item.referenceNumber}>
                  <TableCell className="align-top">
                    <div className="flex flex-col gap-0.5 tabular-nums">
                      <span>{formatDateTime(item.deadline)}</span>
                      <span className="text-xs text-muted-foreground">
                        {daysLeft(item.deadline, now)}
                      </span>
                    </div>
                  </TableCell>
                  <TableCell className="whitespace-normal">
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
                      {(item.restricted || item.alsoFiledAs.length > 0) && (
                        <div className="flex flex-wrap gap-1">
                          {item.restricted && (
                            <Badge variant="secondary">
                              Invited firms only?
                            </Badge>
                          )}
                          {item.alsoFiledAs.length > 0 && (
                            <Badge variant="outline">
                              Filed {item.alsoFiledAs.length + 1} times
                            </Badge>
                          )}
                        </div>
                      )}
                    </div>
                  </TableCell>
                  <TableCell className="text-right align-top tabular-nums">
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
          title="No open tenders match"
          description="Try a shorter stem of the word, another region, or a longer closing window."
        />
      )}

      <footer className="flex flex-col gap-2 text-xs text-muted-foreground">
        <DataAge
          asOf={search.asOf}
          pending={pending}
          onRefresh={() => void refresh()}
        />
        <p className="text-pretty">
          Source: KIMDIS open data.{" "}
          {!search.complete &&
            `KIMDIS matched ${search.total.toLocaleString("el-GR")} notices and only the newest ${search.readLimit} were read${search.filters.region ? ", before the region was applied" : ""}; narrow it with CPV codes, a longer word or fewer days for a complete list. `}
          A tender filed more than once is shown once. Direct awards may take
          offers only from firms the body invited. Times are Athens time.
        </p>
      </footer>
    </div>
  );
}

function daysLeft(deadline: string, now: number): string {
  const days = Math.floor((Date.parse(deadline) - now) / 86_400_000);
  if (days < 1) return "today";
  return days === 1 ? "1 day left" : `${days} days left`;
}
