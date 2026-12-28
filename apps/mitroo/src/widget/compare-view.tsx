import type { App } from "@modelcontextprotocol/ext-apps";
import type { CallToolResult } from "@modelcontextprotocol/client";
import { cn } from "cn";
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
import { formatDate, formatEuros, plural } from "./format";
import { DataAge } from "./parts";

interface Row {
  label: string;
  /** A number to compare, so the highest in the row can stand out. */
  value?: (company: ComparedCompany) => number | null;
  show: (company: ComparedCompany) => ReactNode;
}

const ROWS: Row[] = [
  {
    label: "Νομική μορφή",
    show: (company) => company.register?.legalType ?? "—",
  },
  {
    label: "Κατάσταση",
    show: (company) => company.register?.status ?? "—",
  },
  {
    label: "Δημόσιες συμβάσεις",
    value: (company) => company.contracts?.count ?? null,
    show: (company) =>
      company.contracts ? company.contracts.count.toLocaleString("el-GR") : "—",
  },
  {
    label: "Αξία συμβάσεων",
    value: (company) => company.contracts?.valueWithoutVat ?? null,
    show: (company) =>
      company.contracts ? formatEuros(company.contracts.valueWithoutVat) : "—",
  },
  {
    label: "Κύρια αναθέτουσα αρχή",
    show: (company) => company.contracts?.topAuthority?.name ?? "—",
  },
  {
    label: "Πληρωμές που έλαβε",
    value: (company) => company.payments?.paid ?? null,
    show: (company) =>
      company.payments ? formatEuros(company.payments.paid) : "—",
  },
  {
    label: "Οριστικοποιημένες πληρωμές",
    value: (company) => company.payments?.count ?? null,
    show: (company) =>
      company.payments ? company.payments.count.toLocaleString("el-GR") : "—",
  },
  {
    label: "Κύριος πληρωτής",
    show: (company) => company.payments?.topPayer?.name ?? "—",
  },
];

/**
 * Where the table starts, by number of companies: it needs about 8rem a
 * company beside the labels. Narrower, as on a phone, each figure lists the
 * companies under it instead, so nothing scrolls sideways.
 */
function layout(count: number) {
  if (count <= 2) return { table: "hidden @md:block", list: "@md:hidden" };
  if (count === 3) return { table: "hidden @xl:block", list: "@xl:hidden" };
  return { table: "hidden @2xl:block", list: "@2xl:hidden" };
}

/** A row's figure for each company, with the highest number marked. */
function figures(row: Row, companies: ComparedCompany[]) {
  const values = companies.map((company) => row.value?.(company) ?? null);
  const best = Math.max(...values.map((value) => value ?? -Infinity));
  return companies.map((company, index) => ({
    company,
    className: cn(
      row.value && "tabular-nums",
      row.value && values[index] === best && best > 0 && "font-semibold",
    ),
  }));
}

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
  const widths = layout(companies.length);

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
    <div className="@container flex flex-col gap-4">
      <header className="flex flex-col gap-1">
        <h1 className="text-lg leading-tight font-semibold">
          Σύγκριση {plural(companies.length, "εταιρείας", "εταιρειών")}
        </h1>
        <p className="text-sm text-muted-foreground">
          {period.year === null ? "Τελευταίοι 12 μήνες" : period.year}:{" "}
          {formatDate(period.from)} έως {formatDate(period.to)}
        </p>
      </header>

      <div className={widths.table}>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-36">
                <span className="sr-only">Στοιχείο</span>
              </TableHead>
              {companies.map((company) => (
                <TableHead key={company.afm} className="align-bottom">
                  <CompanyLink company={company} onOpen={onOpen} />
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {ROWS.map((row) => (
              <TableRow key={row.label}>
                <TableCell className="whitespace-normal text-muted-foreground">
                  {row.label}
                </TableCell>
                {figures(row, companies).map(({ company, className }) => (
                  <TableCell
                    key={company.afm}
                    className={cn("whitespace-normal", className)}
                  >
                    {row.show(company)}
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      <div className={cn("flex flex-col gap-4 text-sm", widths.list)}>
        <ul className="flex flex-col gap-1">
          {companies.map((company) => (
            <li key={company.afm}>
              <CompanyLink company={company} onOpen={onOpen} />
            </li>
          ))}
        </ul>
        {ROWS.map((row) => (
          <section key={row.label} className="flex flex-col gap-1">
            <h2 className="font-medium">{row.label}</h2>
            <dl className="flex flex-col gap-1">
              {figures(row, companies).map(({ company, className }) => (
                <div key={company.afm} className="grid grid-cols-2 gap-3">
                  <dt className="truncate text-muted-foreground">
                    {company.name ?? `ΑΦΜ ${company.afm}`}
                  </dt>
                  <dd className={cn("text-right", className)}>
                    {row.show(company)}
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>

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
              Πατήστε «Ανανέωση» για να δοκιμάσετε ξανά.
            </p>
          ))}
        <p className="text-pretty">
          Με έντονα γράμματα η υψηλότερη τιμή σε κάθε στοιχείο. Κάθε σύμβαση
          μετράει μία φορά, χωρίς τις τροποποιήσεις, και η αξία αφορά όσες
          υπέγραψε η εταιρεία μόνη της. Στις πληρωμές μετράει μόνο το μερίδιο
          κάθε εταιρείας από τις οριστικοποιημένες πληρωμές. Αποφάσεις που
          ανακλήθηκαν και συμβάσεις που ακυρώθηκαν δεν μετράνε. Πηγές: ΓΕΜΗ
          (ODC-BY 1.0), ανοιχτά δεδομένα του ΚΗΜΔΗΣ και της Διαύγειας.
        </p>
      </footer>
    </div>
  );
}

function CompanyLink({
  company,
  onOpen,
}: {
  company: ComparedCompany;
  onOpen: (afm: string) => void;
}) {
  return (
    <Button
      variant="link"
      className="h-auto justify-start p-0 text-left whitespace-normal"
      onClick={() => onOpen(company.afm)}
    >
      {company.name ?? `ΑΦΜ ${company.afm}`}
    </Button>
  );
}
