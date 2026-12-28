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
import { formatDate, formatEuros, formatEurosShort, isActive } from "./format";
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
          text?.type === "text" ? text.text : "GEMI did not answer.",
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
        if (result.isError || !batch) throw new Error("GEMI did not answer.");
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
          label="Registered"
          value={company?.incorporationDate?.slice(0, 4) ?? "—"}
          detail={
            company?.incorporationDate
              ? yearsSince(company.incorporationDate)
              : register.status === "no-key"
                ? "GEMI not connected"
                : register.status === "error"
                  ? "GEMI did not answer"
                  : "Not in GEMI"
          }
        />
        <SectionFigure
          label="Public contracts"
          section={contracts}
          value={(data) => data.contracts.toLocaleString("el-GR")}
          detail={(data) =>
            data.jointValueWithoutVat
              ? `${formatEurosShort(data.valueWithoutVat)} alone, ${formatEurosShort(data.jointValueWithoutVat)} jointly, before VAT`
              : `${formatEurosShort(data.valueWithoutVat)} before VAT`
          }
        />
        <SectionFigure
          label="Payments received"
          section={payments}
          value={(data) => formatEurosShort(data.paid)}
          full={(data) => formatEuros(data.paid)}
          detail={(data) => {
            const count =
              data.byType.find((type) => type.typeId === PAYMENT_TYPE_ID)
                ?.count ?? 0;
            return `${count.toLocaleString("el-GR")} finalised payments`;
          }}
        />
        <SectionFigure
          label="Largest payer"
          section={payments}
          value={(data) => data.topPayers[0]?.name ?? "None"}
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
        <div className="-mx-1 overflow-x-auto overflow-y-hidden px-1 py-0.5">
          <TabsList>
            <TabsTrigger value="payments">Payments</TabsTrigger>
            <TabsTrigger value="contracts">Contracts</TabsTrigger>
            <TabsTrigger value="register">Register</TabsTrigger>
            {company && (
              <>
                <TabsTrigger value="people">
                  People
                  <Count
                    value={
                      company.people.filter((person) => person.current).length
                    }
                  />
                </TabsTrigger>
                {owners > 0 && (
                  <TabsTrigger value="ownership">
                    Ownership
                    <Count value={owners} />
                  </TabsTrigger>
                )}
                <TabsTrigger value="history">
                  History
                  <Count value={company.filings.length} />
                </TabsTrigger>
                {company.branches.length > 0 && (
                  <TabsTrigger value="branches">
                    Branches
                    <Count value={company.branches.length} />
                  </TabsTrigger>
                )}
              </>
            )}
          </TabsList>
        </div>
        <TabsContent value="payments">
          <SectionContent section={payments} source="Diavgeia">
            {(data) => <PaymentsTable data={data} onOpen={open} />}
          </SectionContent>
        </TabsContent>
        <TabsContent value="contracts">
          <SectionContent section={contracts} source="KIMDIS">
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
              <PeoplePanel company={company} />
            </TabsContent>
            <TabsContent value="ownership">
              <OwnershipPanel
                app={app}
                state={ownership}
                onOpen={(afm) =>
                  ownership.status === "ready" && onOpen(afm, ownership.graph)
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
          {formatDate(overview.period.from)} to {formatDate(overview.period.to)}
          . Sources: GEMI business register (ODC-BY 1.0), KIMDIS and Diavgeia
          open data, ΑΑΔΕ's published list of debtors. Payment amounts count
          only this company's share of each decision; revoked decisions and
          cancelled contracts are listed but not counted.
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
    ? "this year"
    : years === 1
      ? "1 year ago"
      : `${years} years ago`;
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
    { value: RECENT, label: "Last 12 months" },
    ...Array.from({ length: 6 }, (_, index) => {
      const value = String(current - index);
      return { value, label: value };
    }),
  ];
  return (
    <div className="flex items-center gap-2">
      {pending && <Spinner aria-label="Loading" />}
      <Select
        items={items}
        value={year === null ? RECENT : String(year)}
        onValueChange={onChange}
        disabled={pending}
      >
        <SelectTrigger size="sm" aria-label="Period">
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
    "no-key": "GEMI not connected",
    "not-found": "Not in GEMI",
    error: "GEMI unavailable",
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
    <Figure
      {...props}
      value="Unavailable"
      detail="The register did not answer."
    />
  );
}
