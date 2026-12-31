// The company overview: a header with the key figures, then tabs for public
// money and, once GEMI answers, the register, people, filings and branches.

import type { App } from "@modelcontextprotocol/ext-apps";
import type { CallToolResult } from "@modelcontextprotocol/client";
import { ArrowLeftIcon } from "lucide-react";
import { useState } from "react";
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
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  PAYMENT_TYPE_ID,
  type Branch,
  type CompanyOverview,
  type RegisterSection,
  type Section,
} from "@/shared/overview";
import type { OwnershipGraph } from "@/shared/ownership";
import { PublishedDebts } from "./company-debts";
import { ContractsTable, PaymentsTable, SectionContent } from "./company-money";
import {
  BranchesPanel,
  HistoryPanel,
  MapButton,
  PeoplePanel,
  RegisterPanel,
  RegisterUnavailable,
  type BranchesState,
} from "./company-register";
import {
  formatDate,
  formatEuros,
  formatEurosShort,
  isActive,
  plural,
} from "./format";
import { OwnershipPanel, type OwnershipState } from "./ownership-view";
import { DataAge } from "./parts";

const RECENT = "recent";
/** Branches per request: one minute of GEMI's quota. */
const BRANCH_BATCH = 8;
/** Branches loaded at a time without asking: three minutes of quota. */
const AUTO_BRANCHES = 24;

interface CompanyViewProps {
  app: App;
  overview: CompanyOverview;
  onResult: (result: CallToolResult) => void;
  /** Opens a company from the ownership graph, which comes back with it. */
  onOpen: (afm: string, ownership: OwnershipGraph) => void;
  /** Looks for a person's name in other companies, from one of the tabs. */
  onPerson: (name: string, tab: string, ownership?: OwnershipGraph) => void;
  /** Looks for the companies with the same people. */
  onGroup: (ownership: OwnershipGraph) => void;
  /** Returns to the list the company was opened from. */
  back?: { label: string; onBack: () => void };
  /** The tab to open on, coming back to this company. */
  tab?: string;
  /** Ownership already loaded, coming back from a company it opened. */
  ownership?: OwnershipGraph;
}

export function CompanyView({
  app,
  overview,
  onResult,
  onOpen,
  onPerson,
  onGroup,
  back,
  tab,
  ownership: loaded,
}: CompanyViewProps) {
  const [pending, setPending] = useState(false);
  const [branches, setBranches] = useState<BranchesState>({ status: "idle" });
  const [ownership, setOwnership] = useState<OwnershipState>(
    loaded ? { status: "ready", graph: loaded } : { status: "idle" },
  );
  const { register, contracts, payments } = overview;
  const company = register.status === "found" ? register.company : null;
  // Partners, shareholders and companies in any role: whom the graph shows.
  const owners =
    company?.people.filter(
      (person) =>
        person.current && (person.partner || person.kind === "company"),
    ).length ?? 0;
  const open = (url: string) => void app.openLink({ url });
  // Open on what there is: a firm with no public money is all register.
  const firstTab =
    payments.status === "ok" && payments.items.length
      ? "payments"
      : contracts.status === "ok" && contracts.items.length
        ? "contracts"
        : company
          ? "register"
          : "payments";

  /** Calls the tool again for another period, or for the latest data. */
  async function reload({
    year,
    refresh = false,
  }: {
    year: number | null;
    refresh?: boolean;
  }) {
    setPending(true);
    try {
      const result = await app.callServerTool({
        name: "company_overview",
        arguments: {
          afm: overview.afm,
          ...(year === null ? {} : { year }),
          ...(refresh ? { refresh } : {}),
        },
      });
      onResult(result);
      // Tell the model what the person is now looking at.
      if (!result.isError) {
        void app.updateModelContext({ content: result.content });
      }
    } finally {
      setPending(false);
    }
  }

  /** Follows partner companies up, a GEMI request each, once the tab opens. */
  async function loadOwnership() {
    setOwnership({ status: "loading" });
    try {
      const result = await app.callServerTool({
        name: "company_ownership",
        arguments: { afm: overview.afm },
      });
      const graph = result.structuredContent as OwnershipGraph | undefined;
      if (result.isError || graph?.view !== "ownership") {
        const text = result.content?.find((block) => block.type === "text");
        throw new Error(
          text?.type === "text" ? text.text : "Το ΓΕΜΗ δεν απάντησε.",
        );
      }
      setOwnership({ status: "ready", graph });
    } catch (error) {
      setOwnership({
        status: "error",
        message: error instanceof Error ? error.message : String(error),
      });
    }
  }

  /**
   * Branch records cost a GEMI request each, so they load when opened, a
   * minute's quota at a time, after those the overview already has. Past
   * `AUTO_BRANCHES` the person asks for more.
   */
  async function loadBranches(from: Branch[] = company?.branchDetails ?? []) {
    if (!company) return;
    const total = company.branches.length;
    let loaded = from;
    const missing = company.branches.filter(
      (number) => !loaded.some((branch) => branch.arGemi === number),
    );
    const stop = loaded.length + AUTO_BRANCHES;
    while (missing.length && loaded.length < stop) {
      setBranches({ status: "loading", branches: loaded, total });
      try {
        const result = await app.callServerTool({
          name: "company_branches",
          arguments: { arGemi: missing.splice(0, BRANCH_BATCH) },
        });
        const batch = (result.structuredContent as { branches?: Branch[] })
          ?.branches;
        if (result.isError || !batch) throw new Error("Το ΓΕΜΗ δεν απάντησε.");
        loaded = [...loaded, ...batch];
      } catch (error) {
        setBranches({
          status: "error",
          branches: loaded,
          total,
          message: error instanceof Error ? error.message : String(error),
        });
        return;
      }
    }
    setBranches({ status: "ready", branches: loaded, total });
  }

  return (
    <div className="flex flex-col gap-4">
      {back && (
        <Button
          variant="ghost"
          size="sm"
          className="self-start"
          onClick={back.onBack}
        >
          <ArrowLeftIcon data-icon="inline-start" />
          {back.label}
        </Button>
      )}

      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <h1 className="text-lg leading-tight font-semibold text-balance">
            {overview.name ?? `ΑΦΜ ${overview.afm}`}
          </h1>
          {company?.otherNames[0] && (
            <p className="text-sm text-pretty text-muted-foreground">
              {company.otherNames.slice(0, 2).join(" · ")}
            </p>
          )}
          <p className="flex flex-wrap items-center gap-x-2 text-sm text-muted-foreground tabular-nums">
            <span>ΑΦΜ {overview.afm}</span>
            {company && <span>· ΓΕΜΗ {company.arGemi}</span>}
            {company?.municipality && <span>· {company.municipality}</span>}
            {company?.address && (
              <MapButton
                app={app}
                parts={[company.address, company.municipality]}
              />
            )}
          </p>
          <RegisterBadges register={register} />
        </div>
        <PeriodSelect
          year={overview.period.year}
          pending={pending}
          onChange={(value) => {
            if (value) {
              void reload({ year: value === RECENT ? null : Number(value) });
            }
          }}
        />
      </header>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Figure
          label="Σύσταση"
          value={company?.incorporationDate?.slice(0, 4) ?? "—"}
          detail={
            company?.incorporationDate
              ? yearsSince(company.incorporationDate)
              : register.status === "no-key"
                ? "Χωρίς σύνδεση στο ΓΕΜΗ"
                : register.status === "error"
                  ? "Το ΓΕΜΗ δεν απάντησε"
                  : "Δεν υπάρχει στο ΓΕΜΗ"
          }
        />
        <SectionFigure
          label="Δημόσιες συμβάσεις"
          section={contracts}
          value={(data) => data.contracts.toLocaleString("el-GR")}
          detail={(data) =>
            data.jointValueWithoutVat
              ? `${formatEurosShort(data.valueWithoutVat)} μόνη της, ${formatEurosShort(data.jointValueWithoutVat)} από κοινού, χωρίς\u00a0ΦΠΑ`
              : `${formatEurosShort(data.valueWithoutVat)} χωρίς\u00a0ΦΠΑ`
          }
        />
        <SectionFigure
          label="Πληρωμές που έλαβε"
          section={payments}
          value={(data) => formatEurosShort(data.paid)}
          full={(data) => formatEuros(data.paid)}
          detail={(data) => {
            const count =
              data.byType.find((type) => type.typeId === PAYMENT_TYPE_ID)
                ?.count ?? 0;
            return plural(
              count,
              "οριστικοποιημένη πληρωμή",
              "οριστικοποιημένες πληρωμές",
            );
          }}
        />
        <SectionFigure
          label="Κύριος πληρωτής"
          section={payments}
          value={(data) => data.topPayers[0]?.name ?? "Κανένας"}
          detail={(data) =>
            data.topPayers[0] ? formatEurosShort(data.topPayers[0].amount) : "—"
          }
          truncate
        />
      </div>

      <PublishedDebts app={app} debts={overview.debts} />

      <Tabs
        defaultValue={tab ?? firstTab}
        onValueChange={(value) => {
          if (value === "branches" && branches.status === "idle") {
            void loadBranches();
          }
          if (value === "ownership" && ownership.status === "idle") {
            void loadOwnership();
          }
        }}
      >
        {/* Seven tabs can be wider than the chat, so the row scrolls. */}
        <div className="-mx-1 [scrollbar-width:thin] overflow-x-auto overflow-y-hidden px-1 py-0.5">
          <TabsList>
            <TabsTrigger value="payments">Πληρωμές</TabsTrigger>
            <TabsTrigger value="contracts">Συμβάσεις</TabsTrigger>
            <TabsTrigger value="register">Μητρώο</TabsTrigger>
            {company && (
              <>
                <TabsTrigger value="people">
                  Πρόσωπα
                  <Count
                    value={
                      company.people.filter((person) => person.current).length
                    }
                  />
                </TabsTrigger>
                {owners > 0 && (
                  <TabsTrigger value="ownership">
                    Ιδιοκτησία
                    <Count value={owners} />
                  </TabsTrigger>
                )}
                <TabsTrigger value="history">
                  Ιστορικό
                  {!company.filingsError && (
                    <Count value={company.filings.length} />
                  )}
                </TabsTrigger>
                {company.branches.length > 0 && (
                  <TabsTrigger value="branches">
                    Υποκαταστήματα
                    <Count value={company.branches.length} />
                  </TabsTrigger>
                )}
              </>
            )}
          </TabsList>
        </div>
        <TabsContent value="payments">
          <SectionContent section={payments} source="Η Διαύγεια">
            {(data) => <PaymentsTable data={data} onOpen={open} />}
          </SectionContent>
        </TabsContent>
        <TabsContent value="contracts">
          <SectionContent section={contracts} source="Το ΚΗΜΔΗΣ">
            {(data) => <ContractsTable data={data} onOpen={open} />}
          </SectionContent>
        </TabsContent>
        <TabsContent value="register">
          {register.status === "found" ? (
            <RegisterPanel app={app} company={register.company} />
          ) : (
            <RegisterUnavailable app={app} register={register} />
          )}
        </TabsContent>
        {company && (
          <>
            <TabsContent value="people">
              <PeoplePanel
                company={company}
                onPerson={(name) =>
                  onPerson(
                    name,
                    "people",
                    ownership.status === "ready" ? ownership.graph : undefined,
                  )
                }
              />
            </TabsContent>
            <TabsContent value="ownership">
              <OwnershipPanel
                app={app}
                state={ownership}
                onOpen={(afm) =>
                  ownership.status === "ready" && onOpen(afm, ownership.graph)
                }
                onPerson={(name) =>
                  ownership.status === "ready" &&
                  onPerson(name, "ownership", ownership.graph)
                }
                onGroup={() =>
                  ownership.status === "ready" && onGroup(ownership.graph)
                }
                onRetry={() => void loadOwnership()}
              />
            </TabsContent>
            <TabsContent value="history">
              <HistoryPanel app={app} company={company} />
            </TabsContent>
            <TabsContent value="branches">
              <BranchesPanel
                app={app}
                state={branches}
                onMore={
                  branches.status === "idle"
                    ? undefined
                    : () => void loadBranches(branches.branches)
                }
              />
            </TabsContent>
          </>
        )}
      </Tabs>

      <footer className="flex flex-col gap-2 text-xs text-muted-foreground">
        <DataAge
          asOf={overview.asOf}
          pending={pending}
          onRefresh={() =>
            void reload({ year: overview.period.year, refresh: true })
          }
        />
        <p className="text-pretty">
          {formatDate(overview.period.from)} έως{" "}
          {formatDate(overview.period.to)}. Πηγές: ΓΕΜΗ (ODC-BY 1.0), ανοιχτά
          δεδομένα του ΚΗΜΔΗΣ και της Διαύγειας, λίστα οφειλετών της ΑΑΔΕ. Στις
          πληρωμές μετράει μόνο το μερίδιο της εταιρείας από κάθε απόφαση.
          Αποφάσεις που ανακλήθηκαν και συμβάσεις που ακυρώθηκαν εμφανίζονται,
          αλλά δεν μετράνε στα σύνολα.
        </p>
      </footer>
    </div>
  );
}

function Count({ value }: { value: number }) {
  return (
    <span className="text-xs text-muted-foreground tabular-nums">{value}</span>
  );
}

function yearsSince(date: string): string {
  const years = Math.floor(
    (Date.now() - Date.parse(date)) / (365.25 * 86_400_000),
  );
  return years < 1
    ? "λιγότερο από 1 χρόνο πριν"
    : `πριν από ${plural(years, "χρόνο", "χρόνια")}`;
}

function PeriodSelect({
  year,
  pending,
  onChange,
}: {
  year: number | null;
  pending: boolean;
  onChange: (value: string | null) => void;
}) {
  const [current] = useState(() => new Date().getFullYear());
  const items = [
    { value: RECENT, label: "Τελευταίοι 12 μήνες" },
    ...Array.from({ length: 6 }, (_, index) => {
      const value = String(current - index);
      return { value, label: value };
    }),
  ];
  return (
    <div className="flex items-center gap-2">
      {pending && <Spinner aria-label="Φόρτωση" />}
      <Select
        items={items}
        value={year === null ? RECENT : String(year)}
        onValueChange={onChange}
        disabled={pending}
      >
        <SelectTrigger size="sm" aria-label="Περίοδος">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectGroup>
            {items.map((item) => (
              <SelectItem key={item.value} value={item.value}>
                {item.label}
              </SelectItem>
            ))}
          </SelectGroup>
        </SelectContent>
      </Select>
    </div>
  );
}

function RegisterBadges({ register }: { register: RegisterSection }) {
  if (register.status === "found") {
    const { status, legalType } = register.company;
    return (
      <div className="flex flex-wrap gap-1.5">
        {status && (
          <Badge variant={isActive(status) ? "secondary" : "destructive"}>
            {status}
          </Badge>
        )}
        {legalType && <Badge variant="outline">{legalType}</Badge>}
      </div>
    );
  }
  const label = {
    "no-key": "Χωρίς σύνδεση στο ΓΕΜΗ",
    "not-found": "Δεν υπάρχει στο ΓΕΜΗ",
    error: "Το ΓΕΜΗ δεν απάντησε",
  }[register.status];
  return (
    <div className="flex flex-wrap gap-1.5">
      <Badge variant="outline">{label}</Badge>
    </div>
  );
}

function Figure({
  label,
  value,
  full,
  detail,
  truncate = false,
}: {
  label: string;
  value: string;
  /** The value in full, on hover, when `value` shortens it. */
  full?: string;
  detail: string;
  truncate?: boolean;
}) {
  return (
    <Card size="sm">
      <CardHeader>
        <CardDescription>{label}</CardDescription>
        <CardTitle
          className={truncate ? "truncate" : "tabular-nums"}
          title={truncate ? value : full}
        >
          {value}
        </CardTitle>
      </CardHeader>
      <CardContent className="text-xs text-muted-foreground tabular-nums">
        {detail}
      </CardContent>
    </Card>
  );
}

function SectionFigure<T>({
  section,
  value,
  full,
  detail,
  ...props
}: {
  label: string;
  section: Section<T>;
  value: (data: T) => string;
  full?: (data: T) => string;
  detail: (data: T) => string;
  truncate?: boolean;
}) {
  return section.status === "ok" ? (
    <Figure
      {...props}
      value={value(section)}
      full={full?.(section)}
      detail={detail(section)}
    />
  ) : (
    <Figure {...props} value="Μη διαθέσιμο" detail="Το μητρώο δεν απάντησε." />
  );
}
