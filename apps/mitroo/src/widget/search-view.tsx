import { Button } from "@/components/ui/button";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@/components/ui/empty";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { CompanySearch } from "@/shared/search";

export function SearchView({
  search,
  onOpen,
}: {
  search: CompanySearch;
  onOpen: (afm: string) => void;
}) {
  const source =
    search.source === "gemi"
      ? "From the GEMI business register."
      : search.gemiError
        ? "GEMI did not answer in time, so these are contractors in public contracts (KIMDIS). Companies that never signed one are missing; search again later for the full register."
        : "From contractors in public contracts (KIMDIS). Companies that never signed one appear once GEMI is connected.";
  return (
    <div className="flex flex-col gap-4">
      <header className="flex flex-col gap-1">
        <h1 className="text-lg leading-tight font-semibold text-balance">
          Companies matching “{search.query}”
        </h1>
        <p className="text-sm text-pretty text-muted-foreground">{source}</p>
      </header>
      {search.matches.length ? (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Company</TableHead>
              <TableHead className="w-28">ΑΦΜ</TableHead>
              <TableHead className="w-24">
                <span className="sr-only">Open</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {search.matches.map((match) => (
              <TableRow key={match.afm}>
                <TableCell className="whitespace-normal">
                  <div className="flex flex-col gap-0.5">
                    <span className="font-medium">{match.name}</span>
                    {match.detail && (
                      <span className="text-xs text-muted-foreground">
                        {match.detail}
                      </span>
                    )}
                  </div>
                </TableCell>
                <TableCell className="tabular-nums">{match.afm}</TableCell>
                <TableCell className="text-right">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => onOpen(match.afm)}
                  >
                    Overview
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      ) : (
        <Empty>
          <EmptyHeader>
            <EmptyTitle>No matches</EmptyTitle>
            <EmptyDescription>
              Try a shorter part of the name, in Greek capitals as registers
              store it.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      )}
    </div>
  );
}
