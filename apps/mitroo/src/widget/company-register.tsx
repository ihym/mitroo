// The GEMI tabs of the company view: register details, people, filings and
// branches. They show once GEMI answers for the company.

import type { App } from "@modelcontextprotocol/ext-apps";
import { MapPinIcon } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  mapUrl,
  type Branch,
  type RegisterCompany,
  type RegisterSection,
  type StatementsFiling,
} from "@/shared/overview";
import { formatDate, isActive } from "./format";
import { MoreRows, NothingFound, PAGE } from "./parts";

/** The Register tab's message when GEMI has nothing to show. */
export function RegisterUnavailable({
  register,
}: {
  register: Exclude<RegisterSection, { status: "found" }>;
}) {
  if (register.status === "error") {
    return (
      <Alert variant="destructive">
        <AlertTitle>GEMI did not answer</AlertTitle>
        <AlertDescription>{register.message}</AlertDescription>
      </Alert>
    );
  }
  return register.status === "no-key" ? (
    <NothingFound
      title="GEMI is not connected"
      description="Registration details, people, filings and branches need a GEMI OpenData API key. Add GEMI_API_KEY to the .env file and restart the server."
    />
  ) : (
    <NothingFound
      title="Not in GEMI"
      description="The business register has no company with this tax ID."
    />
  );
}

export function MapButton({
  app,
  parts,
}: {
  app: App;
  parts: (string | null)[];
}) {
  return (
    <Button
      variant="link"
      size="sm"
      className="h-auto p-0"
      onClick={() => void app.openLink({ url: mapUrl(...parts) })}
    >
      <MapPinIcon data-icon="inline-start" />
      Map
    </Button>
  );
}

export function RegisterPanel({
  app,
  company,
}: {
  app: App;
  company: RegisterCompany;
}) {
  const facts: [string, ReactNode][] = [
    ["Legal form", company.legalType],
    [
      "Status",
      company.status &&
        `${company.status}${company.statusSince ? ` since ${formatDate(company.statusSince)}` : ""}`,
    ],
    [
      "Incorporated",
      company.incorporationDate && formatDate(company.incorporationDate),
    ],
    ["GEMI office", company.gemiOffice],
    [
      "Address",
      company.address && (
        <span className="flex flex-wrap items-center gap-x-2">
          {company.address}
          <MapButton
            app={app}
            parts={[company.address, company.municipality]}
          />
        </span>
      ),
    ],
    [
      "Website",
      company.website && (
        <Button
          variant="link"
          className="h-auto p-0"
          onClick={() =>
            company.website && void app.openLink({ url: company.website })
          }
        >
          {company.website}
        </Button>
      ),
    ],
    ["Email", company.email],
    ["Objective", company.objective && <Objective text={company.objective} />],
  ];
  return (
    <div className="flex flex-col gap-4">
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
        {facts
          .filter(([, detail]) => Boolean(detail))
          .map(([term, detail]) => (
            <div key={term} className="contents">
              <dt className="text-muted-foreground">{term}</dt>
              <dd className="text-pretty">{detail}</dd>
            </div>
          ))}
      </dl>

      {company.otherNames.length > 0 && (
        <section className="flex flex-col gap-1.5">
          <h2 className="text-sm font-medium">Also known as</h2>
          <div className="flex flex-wrap gap-1.5">
            {company.otherNames.map((name) => (
              <Badge key={name} variant="outline">
                {name}
              </Badge>
            ))}
          </div>
        </section>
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

      {company.capital.length > 0 && (
        <section className="flex flex-col gap-1.5">
          <h2 className="text-sm font-medium">Capital</h2>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
            {company.capital.map((fact) => (
              <div key={fact.label} className="contents">
                <dt className="text-muted-foreground">{fact.label}</dt>
                <dd className="tabular-nums">{fact.value}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}
    </div>
  );
}

export function PeoplePanel({ company }: { company: RegisterCompany }) {
  const [showFormer, setShowFormer] = useState(false);
  const current = company.people.filter((person) => person.current);
  const former = company.people.filter((person) => !person.current);
  const people = showFormer ? company.people : current;
  const shares = people.some((person) => person.share);

  if (!company.people.length) {
    return (
      <NothingFound
        title="No people listed"
        description="GEMI lists no administrators or partners for this company."
      />
    );
  }
  return (
    <div className="flex flex-col gap-2">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Person</TableHead>
            <TableHead>Role</TableHead>
            <TableHead className="w-24">Since</TableHead>
            <TableHead className="w-20">Signs</TableHead>
            {shares && <TableHead className="w-16 text-right">Share</TableHead>}
          </TableRow>
        </TableHeader>
        <TableBody>
          {people.map((person) => (
            <TableRow
              key={`${person.name}-${person.role}-${person.since}`}
              className={person.current ? undefined : "text-muted-foreground"}
            >
              <TableCell className="whitespace-normal">
                {person.name}
                {person.kind === "company" && (
                  <Badge variant="outline" className="ml-1.5">
                    Company
                  </Badge>
                )}
              </TableCell>
              <TableCell className="whitespace-normal">
                {person.role ?? "—"}
                {person.until &&
                  (person.current
                    ? ` (term to ${formatDate(person.until)})`
                    : ` (until ${formatDate(person.until)})`)}
              </TableCell>
              <TableCell className="tabular-nums">
                {person.since ? formatDate(person.since) : "—"}
              </TableCell>
              <TableCell>
                {person.representation === "alone"
                  ? "Alone"
                  : person.representation === "jointly"
                    ? "Jointly"
                    : "—"}
              </TableCell>
              {shares && (
                <TableCell className="text-right tabular-nums">
                  {person.share ?? "—"}
                </TableCell>
              )}
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {former.length > 0 && (
        <Button
          variant="outline"
          size="sm"
          className="self-start"
          onClick={() => setShowFormer(!showFormer)}
        >
          {showFormer
            ? "Hide former roles"
            : `Show former roles (${former.length})`}
        </Button>
      )}
    </div>
  );
}

export function HistoryPanel({
  app,
  company,
}: {
  app: App;
  company: RegisterCompany;
}) {
  const [shown, setShown] = useState(PAGE);
  if (!company.filings.length) {
    return (
      <NothingFound
        title="No filings"
        description="GEMI lists no decisions or founding documents for this company."
      />
    );
  }
  return (
    <div className="flex flex-col gap-4">
      {company.statements.length > 0 && (
        <Statements app={app} company={company} />
      )}
      <section className="flex flex-col gap-2">
        {company.statements.length > 0 && (
          <h2 className="text-sm font-medium">All filings</h2>
        )}
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-24">Registered</TableHead>
              <TableHead>Filing</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {company.filings.slice(0, shown).map((filing, index) => (
              <TableRow key={filing.kak ?? index}>
                <TableCell className="align-top tabular-nums">
                  {filing.date ? formatDate(filing.date) : "—"}
                </TableCell>
                <TableCell className="whitespace-normal">
                  <div className="flex flex-col gap-0.5">
                    {filing.url ? (
                      <Button
                        variant="link"
                        className="h-auto justify-start p-0 text-left whitespace-normal"
                        onClick={() =>
                          filing.url && void app.openLink({ url: filing.url })
                        }
                      >
                        {filing.subject ?? "Filing"}
                      </Button>
                    ) : (
                      <span className="font-medium">
                        {filing.subject ?? "Filing"}
                      </span>
                    )}
                    {filing.summary && (
                      <span className="text-pretty">{filing.summary}</span>
                    )}
                    <span className="text-xs text-muted-foreground">
                      {[
                        filing.decidedBy,
                        filing.status,
                        filing.kak && `ΚΑΚ ${filing.kak}`,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <MoreRows
          shown={shown}
          read={company.filings.length}
          total={company.filings.length}
          onMore={() => setShown(shown + PAGE)}
        />
      </section>
    </div>
  );
}

/** Statement filings shown before asking for more. */
const STATEMENTS_SHOWN = 5;

/** A company's financial statements on file, to open or have read in the chat. */
function Statements({ app, company }: { app: App; company: RegisterCompany }) {
  const [shown, setShown] = useState(STATEMENTS_SHOWN);
  // Hosts that cannot take a message from the widget get the files only.
  const canAsk = Boolean(app.getHostCapabilities()?.message);

  function ask(filing: StatementsFiling) {
    const year = filing.year ? `${filing.year} ` : "";
    void app.sendMessage({
      role: "user",
      content: [
        {
          type: "text",
          text: `Read the ${year}financial statements of ${company.name} filed with GEMI (read_document with arGemi ${company.arGemi} and ΚΑΚ ${filing.kak}) and summarise turnover, profit before tax, net profit, equity and total assets.`,
        },
      ],
    });
  }

  return (
    <section className="flex flex-col gap-2">
      <h2 className="text-sm font-medium">Financial statements</h2>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="w-16">Year</TableHead>
            <TableHead className="w-24">Filed</TableHead>
            <TableHead>
              <span className="sr-only">Actions</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {company.statements.slice(0, shown).map((filing) => (
            <TableRow key={filing.kak}>
              <TableCell className="tabular-nums">
                {filing.year ?? "—"}
              </TableCell>
              <TableCell className="tabular-nums">
                {filing.date ? formatDate(filing.date) : "—"}
              </TableCell>
              <TableCell>
                <div className="flex flex-wrap justify-end gap-2">
                  {filing.url && (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() =>
                        filing.url && void app.openLink({ url: filing.url })
                      }
                    >
                      Download
                    </Button>
                  )}
                  {canAsk && (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => ask(filing)}
                    >
                      Read in chat
                    </Button>
                  )}
                </div>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <MoreRows
        shown={shown}
        read={company.statements.length}
        total={company.statements.length}
        onMore={() => setShown(shown + PAGE)}
      />
      <p className="text-xs text-pretty text-muted-foreground">
        The year is the one before the meeting that approved the statements;
        each file&apos;s first page states it. GEMI sends the files as
        downloads, PDFs of a few megabytes. Some companies file scans, which
        cannot be read as text.
      </p>
    </section>
  );
}

/**
 * Branches loaded so far. Each is a GEMI request and GEMI answers 8 a
 * minute, so they come in batches and show as they arrive.
 */
export type BranchesState =
  | { status: "idle" }
  | {
      status: "loading" | "ready" | "error";
      branches: Branch[];
      /** All the company's branches, loaded or not. */
      total: number;
      message?: string;
    };

export function BranchesPanel({
  app,
  state,
  onMore,
}: {
  app: App;
  state: BranchesState;
  /** Loads the next batch; given while branches are left to load. */
  onMore?: () => void;
}) {
  if (state.status === "idle") {
    return (
      <div className="grid gap-3 sm:grid-cols-2" aria-busy="true">
        <Skeleton className="h-24" />
        <Skeleton className="h-24" />
      </div>
    );
  }
  const left = state.total - state.branches.length;
  return (
    <div className="flex flex-col gap-3">
      {state.status === "error" && (
        <Alert variant="destructive">
          <AlertTitle>Couldn't load every branch</AlertTitle>
          <AlertDescription>{state.message}</AlertDescription>
        </Alert>
      )}
      <div
        className="grid gap-3 sm:grid-cols-2"
        aria-busy={state.status === "loading"}
      >
        {state.branches.map((branch) => (
          <Card key={branch.arGemi} size="sm">
            <CardHeader>
              <CardTitle className="text-pretty">
                {branch.name ?? `ΓΕΜΗ ${branch.arGemi}`}
              </CardTitle>
              <CardDescription className="flex flex-col gap-1">
                <span className="tabular-nums">ΓΕΜΗ {branch.arGemi}</span>
                {branch.address && <span>{branch.address}</span>}
                <span className="flex flex-wrap items-center gap-2">
                  {branch.status && (
                    <Badge
                      variant={
                        isActive(branch.status) ? "secondary" : "destructive"
                      }
                    >
                      {branch.status}
                    </Badge>
                  )}
                  {branch.address && (
                    <MapButton
                      app={app}
                      parts={[branch.address, branch.municipality]}
                    />
                  )}
                </span>
              </CardDescription>
            </CardHeader>
          </Card>
        ))}
        {state.status === "loading" && <Skeleton className="h-24" />}
      </div>
      {left > 0 && (
        <p className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          {state.status === "loading"
            ? `Loading ${left} more branches from GEMI, which answers 8 requests a minute, so this can take a while.`
            : `${left} more branches not loaded yet.`}
          {state.status !== "loading" && onMore && (
            <Button variant="outline" size="sm" onClick={onMore}>
              Load more
            </Button>
          )}
        </p>
      )}
    </div>
  );
}

/** Characters past which the objects clause starts folded. */
const LONG_OBJECTIVE = 320;

/** A company's objects clause, which GEMI often holds in full: pages long. */
function Objective({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  if (text.length <= LONG_OBJECTIVE) return text;
  return (
    <span className="flex flex-col items-start gap-1">
      <span className={open ? undefined : "line-clamp-4"}>{text}</span>
      <Button
        variant="link"
        size="sm"
        className="h-auto p-0"
        onClick={() => setOpen(!open)}
      >
        {open ? "Show less" : "Show all"}
      </Button>
    </span>
  );
}
