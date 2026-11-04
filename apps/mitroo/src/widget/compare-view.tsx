import type { App } from "@modelcontextprotocol/ext-apps";
import type { CallToolResult } from "@modelcontextprotocol/client";
import { useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { CompanyComparison, ComparedCompany } from "@/shared/compare";
import { formatDate, formatEuros } from "./format";
import { DataAge } from "./parts";

interface Row {
  label: string;
  /** A number to compare, so the highest in the row can stand out. */
  value?: (company: ComparedCompany) => number | null;
  show: (company: ComparedCompany) => ReactNode;
}

const ROWS: Row[] = [
  {
    label: "Legal form",
    show: (company) => company.register?.legalType ?? "—",
  },
  {
    label: "Status",
    show: (company) => company.register?.status ?? "—",
  },
  {
    label: "Public contracts",
    value: (company) => company.contracts?.count ?? null,
    show: (company) =>
      company.contracts ? company.contracts.count.toLocaleString("el-GR") : "—",
  },
  {
    label: "Contract value",
    value: (company) => company.contracts?.valueWithoutVat ?? null,
    show: (company) =>
      company.contracts ? formatEuros(company.contracts.valueWithoutVat) : "—",
  },
  {
    label: "Largest authority",
    show: (company) => company.contracts?.topAuthority?.name ?? "—",
  },
  {
    label: "Payments received",
    value: (company) => company.payments?.paid ?? null,
    show: (company) =>
      company.payments ? formatEuros(company.payments.paid) : "—",
  },
  {
    label: "Finalised payments",
    value: (company) => company.payments?.count ?? null,
    show: (company) =>
      company.payments ? company.payments.count.toLocaleString("el-GR") : "—",
  },
  {
    label: "Largest payer",
    show: (company) => company.payments?.topPayer?.name ?? "—",
  },
];

export function CompareView({
  app,
  comparison,
  onResult,
  onOpen,
}: {
  app: App;
  comparison: CompanyComparison;
  onResult: (result: CallToolResult) => void;
  onOpen: (afm: string) => void;
}) {
  const [pending, setPending] = useState(false);
  const { period, companies } = comparison;

  async function refresh() {
    setPending(true);
    try {
      const result = await app.callServerTool({
        name: "compare_companies",
        arguments: {
          afms: companies.map((company) => company.afm),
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
        <h1 className="text-lg leading-tight font-semibold">
          Comparing {companies.length} companies
        </h1>
        <p className="text-sm text-muted-foreground">
          {period.year === null ? "Last 12 months" : period.year}:{" "}
          {formatDate(period.from)} to {formatDate(period.to)}
        </p>
      </header>

      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="w-36">
              <span className="sr-only">Figure</span>
            </TableHead>
            {companies.map((company) => (
              <TableHead key={company.afm} className="align-bottom">
                <Button
                  variant="link"
                  className="h-auto justify-start p-0 text-left whitespace-normal"
                  onClick={() => onOpen(company.afm)}
                >
                  {company.name ?? `ΑΦΜ ${company.afm}`}
                </Button>
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {ROWS.map((row) => {
            const values = companies.map(
              (company) => row.value?.(company) ?? null,
            );
            const best = Math.max(...values.map((value) => value ?? -Infinity));
            return (
              <TableRow key={row.label}>
                <TableCell className="text-muted-foreground">
                  {row.label}
                </TableCell>
                {companies.map((company, index) => (
                  <TableCell
                    key={company.afm}
                    className={
                      row.value
                        ? values[index] === best && best > 0
                          ? "font-semibold whitespace-normal tabular-nums"
                          : "whitespace-normal tabular-nums"
                        : "whitespace-normal"
                    }
                  >
                    {row.show(company)}
                  </TableCell>
                ))}
              </TableRow>
            );
          })}
        </TableBody>
      </Table>

      <footer className="flex flex-col gap-2 text-xs text-muted-foreground">
        <DataAge
          asOf={comparison.asOf}
          pending={pending}
          onRefresh={() => void refresh()}
        />
        {companies
          .filter((company) => company.errors.length)
          .map((company) => (
            <p key={company.afm} className="text-destructive">
              {company.name ?? company.afm}: {company.errors.join(", ")}.
              Refresh to try again.
            </p>
          ))}
        <p className="text-pretty">
          The highest figure in each row is in bold. Payments count only each
          company's share of finalised payments; revoked decisions and cancelled
          contracts are left out. Sources: GEMI business register (ODC-BY 1.0),
          KIMDIS and Diavgeia open data.
        </p>
      </footer>
    </div>
  );
}
