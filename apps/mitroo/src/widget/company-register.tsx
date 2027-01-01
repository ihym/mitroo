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
import { formatDate, isActive, plural } from "./format";
import { GemiKeyMissing, MoreRows, NothingFound, PAGE } from "./parts";

/** The Register tab's message when GEMI has nothing to show. */
export function RegisterUnavailable({
  app,
  register,
}: {
  app: App;
  register: Exclude<RegisterSection, { status: "found" }>;
}) {
  if (register.status === "error") {
    return (
      <Alert variant="destructive">
        <AlertTitle>Το ΓΕΜΗ δεν απάντησε</AlertTitle>
        <AlertDescription>{register.message}</AlertDescription>
      </Alert>
    );
  }
  return register.status === "no-key" ? (
    <GemiKeyMissing
      app={app}
      needs="Τα στοιχεία μητρώου, τα πρόσωπα, οι πράξεις και τα υποκαταστήματα χρειάζονται"
    />
  ) : (
    <NothingFound
      title="Δεν υπάρχει στο ΓΕΜΗ"
      description="Το Γενικό Εμπορικό Μητρώο δεν έχει εταιρεία με αυτό το ΑΦΜ."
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
      Χάρτης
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
    ["Νομική μορφή", company.legalType],
    [
      "Κατάσταση",
      company.status &&
        `${company.status}${company.statusSince ? ` από ${formatDate(company.statusSince)}` : ""}`,
    ],
    [
      "Σύσταση",
      company.incorporationDate && formatDate(company.incorporationDate),
    ],
    ["Υπηρεσία ΓΕΜΗ", company.gemiOffice],
    [
      "Στο ίδιο ΑΦΜ",
      company.sameAfm
        .map(({ name, status }) => (status ? `${name} (${status})` : name))
        .join(", "),
    ],
    [
      "Διεύθυνση",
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
      "Ιστοσελίδα",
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
    ["Ηλ. ταχυδρομείο", company.email],
    ["Σκοπός", company.objective && <Objective text={company.objective} />],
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
          <h2 className="text-sm font-medium">Άλλες επωνυμίες και τίτλοι</h2>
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
              <TableHead className="w-28">ΚΑΔ</TableHead>
              <TableHead>Περιγραφή</TableHead>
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
          <h2 className="text-sm font-medium">Κεφάλαιο</h2>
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

/** How a person signs for the company. */
const SIGNS = { alone: "Μεμονωμένα", jointly: "Από κοινού" };

export function PeoplePanel({
  company,
  onPerson,
}: {
  company: RegisterCompany;
  onPerson: (name: string) => void;
}) {
  const [showFormer, setShowFormer] = useState(false);
  const current = company.people.filter((person) => person.current);
  const former = company.people.filter((person) => !person.current);
  const people = showFormer ? company.people : current;
  const shares = people.some((person) => person.share);

  if (!company.people.length) {
    return (
      <NothingFound
        title="Δεν αναφέρονται πρόσωπα"
        description="Το ΓΕΜΗ δεν έχει μέλη Δ.Σ., διαχειριστές ή εταίρους για αυτή την εταιρεία."
      />
    );
  }
  return (
    <div className="flex flex-col gap-2">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Πρόσωπο</TableHead>
            <TableHead>Ιδιότητα</TableHead>
            {/* On a phone these two go under the role. */}
            <TableHead className="hidden w-24 sm:table-cell">Από</TableHead>
            <TableHead className="hidden w-20 sm:table-cell">
              Υπογράφει
            </TableHead>
            {shares && (
              <TableHead className="w-16 text-right">Ποσοστό</TableHead>
            )}
          </TableRow>
        </TableHeader>
        <TableBody>
          {people.map((person) => (
            <TableRow
              key={`${person.name}-${person.role}-${person.since}`}
              className={person.current ? undefined : "text-muted-foreground"}
            >
              <TableCell className="whitespace-normal">
                {person.kind === "company" ? (
                  <span className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                    {person.name}
                    <Badge variant="outline">Εταιρεία</Badge>
                  </span>
                ) : (
                  <button
                    type="button"
                    className="cursor-pointer rounded-sm text-left underline decoration-muted-foreground/50 underline-offset-4 hover:decoration-current focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
                    title="Αναζήτηση του ονόματος σε άλλες εταιρείες"
                    onClick={() => onPerson(person.name)}
                  >
                    {person.name}
                  </button>
                )}
              </TableCell>
              <TableCell className="whitespace-normal">
                {person.role ?? "—"}
                {person.until &&
                  (person.current
                    ? ` (θητεία έως ${formatDate(person.until)})`
                    : ` (έως ${formatDate(person.until)})`)}
                <span className="block text-xs text-muted-foreground sm:hidden">
                  {[
                    person.since && `από ${formatDate(person.since)}`,
                    person.representation &&
                      `υπογράφει ${SIGNS[person.representation].toLowerCase()}`,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </TableCell>
              <TableCell className="hidden tabular-nums sm:table-cell">
                {person.since ? formatDate(person.since) : "—"}
              </TableCell>
              <TableCell className="hidden sm:table-cell">
                {person.representation ? SIGNS[person.representation] : "—"}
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
            ? "Απόκρυψη παλαιότερων ιδιοτήτων"
            : `Εμφάνιση παλαιότερων ιδιοτήτων (${former.length})`}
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
  if (company.filingsError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Το ΓΕΜΗ δεν έδωσε τις πράξεις</AlertTitle>
        <AlertDescription>
          {company.filingsError}. Δεν σημαίνει ότι δεν υπάρχουν. Δοκιμάστε ξανά
          σε ένα λεπτό.
        </AlertDescription>
      </Alert>
    );
  }
  if (!company.filings.length) {
    return (
      <NothingFound
        title="Δεν υπάρχουν πράξεις"
        description="Το ΓΕΜΗ δεν έχει αποφάσεις ή έγγραφα σύστασης για αυτή την εταιρεία."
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
          <h2 className="text-sm font-medium">Όλες οι πράξεις</h2>
        )}
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-24">Καταχώριση</TableHead>
              <TableHead>Πράξη</TableHead>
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
                        {filing.subject ?? "Πράξη"}
                      </Button>
                    ) : (
                      <span className="font-medium">
                        {filing.subject ?? "Πράξη"}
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
    const year = filing.year ? ` της χρήσης ${filing.year}` : "";
    void app.sendMessage({
      role: "user",
      content: [
        {
          type: "text",
          text: `Διάβασε τις οικονομικές καταστάσεις${year} της εταιρείας ${company.name} από το ΓΕΜΗ (read_document με arGemi ${company.arGemi} και ΚΑΚ ${filing.kak}) και δώσε μου συνοπτικά τον κύκλο εργασιών, τα κέρδη προ φόρων, τα καθαρά κέρδη, τα ίδια κεφάλαια και το σύνολο ενεργητικού.`,
        },
      ],
    });
  }

  return (
    <section className="flex flex-col gap-2">
      <h2 className="text-sm font-medium">Οικονομικές καταστάσεις</h2>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="w-16">Χρήση</TableHead>
            <TableHead className="w-24">Καταχώριση</TableHead>
            <TableHead>
              <span className="sr-only">Ενέργειες</span>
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
                      Λήψη
                    </Button>
                  )}
                  {canAsk && (
                    <Button
                      variant="outline"
                      size="sm"
                      title="Ζητά από τον βοηθό να διαβάσει το αρχείο στη συνομιλία"
                      onClick={() => ask(filing)}
                    >
                      Σύνοψη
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
        Ως χρήση εμφανίζεται το έτος πριν από τη συνέλευση που ενέκρινε τις
        καταστάσεις. Η πρώτη σελίδα κάθε αρχείου τη γράφει με ακρίβεια. Το ΓΕΜΗ
        στέλνει τα αρχεία για λήψη, σε PDF λίγων MB. Κάποιες εταιρείες
        καταθέτουν σαρωμένα έγγραφα, που δεν διαβάζονται ως κείμενο.
        {canAsk && " Με τη «Σύνοψη» ο βοηθός διαβάζει το αρχείο στη συνομιλία."}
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
          <AlertTitle>Δεν φορτώθηκαν όλα τα υποκαταστήματα</AlertTitle>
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
            ? `${left === 1 ? "Φορτώνεται" : "Φορτώνονται"} ακόμη ${plural(left, "υποκατάστημα", "υποκαταστήματα")}. Το ΓΕΜΗ απαντά σε 8 ερωτήματα το λεπτό, οπότε ίσως αργήσει.`
            : `${plural(left, "υποκατάστημα δεν έχει", "υποκαταστήματα δεν έχουν")} φορτωθεί ακόμη.`}
          {state.status !== "loading" && onMore && (
            <Button variant="outline" size="sm" onClick={onMore}>
              Φόρτωση περισσότερων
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
        {open ? "Λιγότερα" : "Όλο το κείμενο"}
      </Button>
    </span>
  );
}
