import type { App } from "@modelcontextprotocol/ext-apps";
import type { CallToolResult } from "@modelcontextprotocol/client";
import { ArrowLeftIcon, RefreshCwIcon } from "lucide-react";
import { useState, type ReactNode } from "react";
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
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@/components/ui/empty";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  diavgeiaDecisionUrl,
  kimdisContractUrl,
  PAYMENT_TYPE_ID,
  type CompanyOverview,
  type ContractsData,
  type PaymentsData,
  type RegisterSection,
  type Section,
} from "@/shared/overview";
import { formatDate, formatDateTime, formatEuros } from "./format";

const PAGE = 10;
const RECENT = "recent";

interface CompanyViewProps {
  app: App;
  overview: CompanyOverview;
  onResult: (result: CallToolResult) => void;
  /** Returns to the search results the company was opened from. */
  onBack?: () => void;
}

export function CompanyView({
  app,
  overview,
  onResult,
  onBack,
}: CompanyViewProps) {
  const [pending, setPending] = useState(false);
  const { register, contracts, payments } = overview;
  const open = (url: string) => void app.openLink({ url });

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

  function changePeriod(value: string | null) {
    if (value) void reload({ year: value === RECENT ? null : Number(value) });
  }

  return (
    <div className="flex flex-col gap-4">
      {onBack && (
        <Button
          variant="ghost"
          size="sm"
          className="self-start"
          onClick={onBack}
        >
          <ArrowLeftIcon data-icon="inline-start" />
          Search results
        </Button>
      )}
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <h1 className="text-lg leading-tight font-semibold text-balance">
            {overview.name ?? `ΑΦΜ ${overview.afm}`}
          </h1>
          <p className="text-sm text-muted-foreground tabular-nums">
            ΑΦΜ {overview.afm}
            {register.status === "found" &&
              ` · ΓΕΜΗ ${register.company.arGemi}`}
          </p>
          <RegisterBadges register={register} />
        </div>
        <PeriodSelect
          year={overview.period.year}
          pending={pending}
          onChange={changePeriod}
        />
      </header>

      <div className="grid gap-3 sm:grid-cols-3">
        <Stat
          label="Public contracts"
          section={contracts}
          value={(data) => data.total.toLocaleString("el-GR")}
          detail={(data) => `${formatEuros(data.valueWithoutVat)} before VAT`}
        />
        <Stat
          label="Payments received"
          section={payments}
          value={(data) => formatEuros(data.paid)}
          detail={(data) => {
            const count =
              data.byType.find((type) => type.typeId === PAYMENT_TYPE_ID)
                ?.count ?? 0;
            return `${count.toLocaleString("el-GR")} finalised payments`;
          }}
        />
        <Stat
          label="Largest payer"
          section={payments}
          value={(data) => data.topPayers[0]?.name ?? "None"}
          detail={(data) =>
            data.topPayers[0] ? formatEuros(data.topPayers[0].amount) : "—"
          }
          truncate
        />
      </div>

      <Tabs defaultValue="payments">
        <TabsList>
          <TabsTrigger value="payments">Payments</TabsTrigger>
          <TabsTrigger value="contracts">Contracts</TabsTrigger>
          <TabsTrigger value="register">Register</TabsTrigger>
        </TabsList>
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
          <RegisterDetails register={register} />
        </TabsContent>
      </Tabs>

      <footer className="flex flex-col gap-2 text-xs text-muted-foreground">
        <div className="flex flex-wrap items-center gap-2">
          <span className="tabular-nums">
            Data as of {formatDateTime(overview.asOf)}
          </span>
          <Button
            variant="ghost"
            size="sm"
            disabled={pending}
            onClick={() =>
              void reload({ year: overview.period.year, refresh: true })
            }
          >
            <RefreshCwIcon data-icon="inline-start" />
            Refresh
          </Button>
        </div>
        <p className="text-pretty">
          {formatDate(overview.period.from)} to {formatDate(overview.period.to)}
          . Sources: GEMI business register (ODC-BY 1.0), KIMDIS and Diavgeia
          open data. Payment amounts count only this company's share of each
          decision; revoked decisions and cancelled contracts are listed but not
          counted.
        </p>
      </footer>
    </div>
  );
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
  const current = new Date().getFullYear();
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
        {status && <Badge variant="secondary">{status}</Badge>}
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

function Stat<T>({
  label,
  section,
  value,
  detail,
  truncate = false,
}: {
  label: string;
  section: Section<T>;
  value: (data: T) => string;
  detail: (data: T) => string;
  truncate?: boolean;
}) {
  const ok = section.status === "ok";
  return (
    <Card size="sm">
      <CardHeader>
        <CardDescription>{label}</CardDescription>
        <CardTitle
          className={truncate ? "truncate" : "tabular-nums"}
          title={ok && truncate ? value(section) : undefined}
        >
          {ok ? value(section) : "Unavailable"}
        </CardTitle>
      </CardHeader>
      <CardContent className="text-xs text-muted-foreground tabular-nums">
        {ok ? detail(section) : "The register did not answer."}
      </CardContent>
    </Card>
  );
}

function SectionContent<T>({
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

function PaymentsTable({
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

function ContractsTable({
  data,
  onOpen,
}: {
  data: ContractsData;
  onOpen: (url: string) => void;
}) {
  const [shown, setShown] = useState(PAGE);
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
            <TableHead className="w-24">Signed</TableHead>
            <TableHead>Contract</TableHead>
            <TableHead className="text-right">Before VAT</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {data.items.slice(0, shown).map((item) => (
            <TableRow key={item.referenceNumber}>
              <TableCell className="align-top tabular-nums">
                {item.signedDate ? formatDate(item.signedDate) : "—"}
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
                  {item.cancelled && (
                    <Badge variant="destructive">Cancelled</Badge>
                  )}
                </div>
              </TableCell>
              <TableCell className="text-right align-top tabular-nums">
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
        read={data.items.length}
        total={data.total}
        onMore={() => setShown(shown + PAGE)}
      />
    </div>
  );
}

function MoreRows({
  shown,
  read,
  total,
  onMore,
}: {
  shown: number;
  read: number;
  total: number;
  onMore: () => void;
}) {
  return (
    <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
      <span className="tabular-nums">
        {Math.min(shown, read).toLocaleString("el-GR")} of{" "}
        {total.toLocaleString("el-GR")}
        {read < total &&
          ` (the latest ${read.toLocaleString("el-GR")} were read)`}
      </span>
      {shown < read && (
        <Button variant="outline" size="sm" onClick={onMore}>
          Show more
        </Button>
      )}
    </div>
  );
}

function RegisterDetails({ register }: { register: RegisterSection }) {
  if (register.status === "no-key") {
    return (
      <NothingFound
        title="GEMI is not connected"
        description="Registration details need a GEMI OpenData API key. Add GEMI_API_KEY to the .env file and restart the server."
      />
    );
  }
  if (register.status === "not-found") {
    return (
      <NothingFound
        title="Not in GEMI"
        description="The business register has no company with this tax ID."
      />
    );
  }
  if (register.status === "error") {
    return (
      <Alert variant="destructive">
        <AlertTitle>GEMI did not answer</AlertTitle>
        <AlertDescription>{register.message}</AlertDescription>
      </Alert>
    );
  }

  const { company } = register;
  const facts: [string, string | null][] = [
    ["Legal form", company.legalType],
    ["Status", company.status],
    [
      "Incorporated",
      company.incorporationDate && formatDate(company.incorporationDate),
    ],
    ["Address", company.address],
    ["Objective", company.objective],
  ];
  return (
    <div className="flex flex-col gap-4">
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
        {facts
          .filter((fact): fact is [string, string] => Boolean(fact[1]))
          .map(([term, detail]) => (
            <div key={term} className="contents">
              <dt className="text-muted-foreground">{term}</dt>
              <dd className="text-pretty">{detail}</dd>
            </div>
          ))}
      </dl>
      {company.people.length > 0 && (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Person</TableHead>
              <TableHead>Role</TableHead>
              <TableHead className="w-24">Since</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {company.people.map((person) => (
              <TableRow key={`${person.name}-${person.role}`}>
                <TableCell className="whitespace-normal">
                  {person.name}
                </TableCell>
                <TableCell className="whitespace-normal">
                  {person.role ?? "—"}
                </TableCell>
                <TableCell className="tabular-nums">
                  {person.since ? formatDate(person.since) : "—"}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      {company.activities.length > 0 && (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-28">Activity code</TableHead>
              <TableHead>Description</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {company.activities.map((activity) => (
              <TableRow key={activity.code}>
                <TableCell className="align-top tabular-nums">
                  {activity.code}
                </TableCell>
                <TableCell className="whitespace-normal">
                  {activity.description}
                  {activity.type && (
                    <span className="text-muted-foreground">
                      {" "}
                      · {activity.type}
                    </span>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </div>
  );
}

function NothingFound({
  title,
  description,
}: {
  title: string;
  description: string;
}) {
  return (
    <Empty>
      <EmptyHeader>
        <EmptyTitle>{title}</EmptyTitle>
        <EmptyDescription>{description}</EmptyDescription>
      </EmptyHeader>
    </Empty>
  );
}
