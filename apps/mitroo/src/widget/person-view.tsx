// The companies whose GEMI record names a person. Namesakes look alike in
// GEMI, so the view lists entries and never speaks of one person's companies.

import type { App } from "@modelcontextprotocol/ext-apps";
import { cn } from "cn";
import { ArrowLeftIcon } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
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
import type { PersonMatch, PersonSearch } from "@/shared/person";
import { formatDate, isActive } from "./format";
import { GemiKeyMissing, MoreRows, PAGE } from "./parts";

export function PersonView({
  app,
  search,
  onOpen,
  onAgain,
  onName,
  back,
}: {
  app: App;
  search: PersonSearch;
  onOpen: (afm: string) => void;
  /** Searches the same name again, which checks more companies in GEMI. */
  onAgain: () => void;
  /** Searches a suggested name. */
  onName: (name: string) => void;
  back?: { label: string; onBack: () => void };
}) {
  const { roles, soleTraders, suggestions } = search;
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
      <header className="flex flex-col gap-1">
        <h1 className="text-lg leading-tight font-semibold text-balance">
          Εταιρείες που αναφέρουν το όνομα «{search.query}»
        </h1>
        <p className="text-sm text-pretty text-muted-foreground">
          Το ΓΕΜΗ δεν ξεχωρίζει τις συνωνυμίες, οπότε μπορεί να πρόκειται για
          διαφορετικά πρόσωπα.
        </p>
      </header>
      {roles.status === "no-key" && soleTraders.status === "no-key" ? (
        <GemiKeyMissing
          app={app}
          needs="Η αναζήτηση με όνομα προσώπου χρειάζεται"
        />
      ) : (
        <>
          {suggestions.length > 0 && (
            <Suggestions names={suggestions} onName={onName} />
          )}
          <Roles roles={roles} onOpen={onOpen} onAgain={onAgain} />
          <SoleTraders
            soleTraders={soleTraders}
            onOpen={onOpen}
            onAgain={onAgain}
          />
        </>
      )}
      <footer className="text-xs text-pretty text-muted-foreground">
        Πηγή: ΓΕΜΗ (ODC-BY 1.0).
        {roles.status === "ok" &&
          ` Οι εταιρείες προς έλεγχο προκύπτουν από ανάγνωση του μητρώου στις ${formatDate(roles.asOf)}. Οι ιδιότητες και οι ημερομηνίες είναι από το ΓΕΜΗ.`}
      </footer>
    </div>
  );
}

function Suggestions({
  names,
  onName,
}: {
  names: string[];
  onName: (name: string) => void;
}) {
  return (
    <Alert>
      <AlertTitle>Μήπως εννοείτε κάποιο από αυτά;</AlertTitle>
      <AlertDescription className="flex flex-col items-start gap-2">
        Δεν βρέθηκε κάτι ως τώρα, και το επώνυμο ίσως έχει ορθογραφικό λάθος. Τα
        παρακάτω επώνυμα μοιάζουν και υπάρχουν στο ΓΕΜΗ.
        <div className="flex flex-wrap gap-2">
          {names.map((name) => (
            <Button
              key={name}
              variant="outline"
              size="sm"
              onClick={() => onName(name)}
            >
              {name}
            </Button>
          ))}
        </div>
      </AlertDescription>
    </Alert>
  );
}

function Roles({
  roles,
  onOpen,
  onAgain,
}: {
  roles: PersonSearch["roles"];
  onOpen: (afm: string) => void;
  onAgain: () => void;
}) {
  return (
    <Section title="Μέλη Δ.Σ., διαχειριστές και εταίροι">
      {roles.status === "error" ? (
        // Its own list of companies may have failed instead of GEMI.
        <Failed
          title="Η αναζήτηση δεν ολοκληρώθηκε"
          message={roles.message}
          onAgain={onAgain}
        />
      ) : roles.status === "no-key" ? (
        <NoKey />
      ) : roles.status === "short-name" ? (
        <Alert>
          <AlertTitle>Χρειάζεται ολόκληρο το ονοματεπώνυμο</AlertTitle>
          <AlertDescription>
            Δεν έγινε αναζήτηση εδώ. Ψάξτε ξανά με ολόκληρο το επώνυμο και το
            μικρό όνομα, χωρίς αρχικά.
          </AlertDescription>
        </Alert>
      ) : (
        <Matches roles={roles} onOpen={onOpen} onAgain={onAgain} />
      )}
    </Section>
  );
}

function Matches({
  roles: { matches, possible, checked, full },
  onOpen,
  onAgain,
}: {
  roles: Extract<PersonSearch["roles"], { status: "ok" }>;
  onOpen: (afm: string) => void;
  onAgain: () => void;
}) {
  const [shown, setShown] = useState(PAGE);
  const partial = checked < possible;
  return (
    <>
      {partial && full && (
        <Alert>
          <AlertTitle>Υπάρχουν κι άλλες εταιρείες</AlertTitle>
          <AlertDescription>
            Η λίστα σταματά στα {matches.length} αποτελέσματα. Για να τη
            στενέψετε, ψάξτε ξανά και με το πατρώνυμο.
          </AlertDescription>
        </Alert>
      )}
      {partial && !full && (
        <Alert>
          <AlertTitle>Δεν ελέγχθηκαν όλες οι εταιρείες</AlertTitle>
          <AlertDescription className="flex flex-col items-start gap-2">
            Στο ΓΕΜΗ {checked === 1 ? "ελέγχθηκε" : "ελέγχθηκαν"}{" "}
            {checked.toLocaleString("el-GR")} από τις{" "}
            {possible.toLocaleString("el-GR")} εταιρείες που ίσως αναφέρουν το
            όνομα, οπότε μπορεί να λείπουν κάποιες. Αν ψάξετε ξανά σε ένα λεπτό,
            θα ελεγχθούν περισσότερες.
            <Again onAgain={onAgain} />
          </AlertDescription>
        </Alert>
      )}
      {matches.length ? (
        <>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Όνομα και ιδιότητα</TableHead>
                <TableHead>Εταιρεία</TableHead>
                <OpenHead className="hidden sm:table-cell" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {matches.slice(0, shown).map((match, position) => (
                <TableRow
                  // One name can sit twice in namesake companies without a
                  // tax ID, and the list never reorders.
                  key={position}
                  className={
                    match.current ? undefined : "text-muted-foreground"
                  }
                >
                  <TableCell className="whitespace-normal">
                    <Stack main={match.person} below={roleOf(match)} />
                  </TableCell>
                  <TableCell className="whitespace-normal">
                    <Stack
                      main={match.company.name}
                      below={[
                        match.company.legalType,
                        match.company.afm && `ΑΦΜ ${match.company.afm}`,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    />
                    {match.company.status &&
                      !isActive(match.company.status) && (
                        <Badge variant="destructive">
                          {match.company.status}
                        </Badge>
                      )}
                    {/* On a phone a third column does not fit. */}
                    <div className="mt-1 sm:hidden">
                      <OpenButton afm={match.company.afm} onOpen={onOpen} />
                    </div>
                  </TableCell>
                  <TableCell className="hidden text-right sm:table-cell">
                    <OpenButton afm={match.company.afm} onOpen={onOpen} />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <MoreRows
            shown={shown}
            read={matches.length}
            total={matches.length}
            onMore={() => setShown(shown + PAGE)}
          />
        </>
      ) : (
        <None>
          {partial ? "Καμία από όσες ελέγχθηκαν ως τώρα." : undefined}
        </None>
      )}
    </>
  );
}

function SoleTraders({
  soleTraders,
  onOpen,
  onAgain,
}: {
  soleTraders: PersonSearch["soleTraders"];
  onOpen: (afm: string) => void;
  onAgain: () => void;
}) {
  return (
    <Section title="Ατομικές επιχειρήσεις">
      {soleTraders.status === "error" ? (
        <Failed
          title="Το ΓΕΜΗ δεν απάντησε"
          message={soleTraders.message}
          onAgain={onAgain}
        />
      ) : soleTraders.status === "no-key" ? (
        <NoKey />
      ) : soleTraders.matches.length ? (
        <>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Επωνυμία</TableHead>
                <OpenHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {soleTraders.matches.map((match) => (
                <TableRow key={match.afm}>
                  <TableCell className="whitespace-normal">
                    <Stack main={match.name} below={match.detail ?? ""} />
                  </TableCell>
                  <TableCell className="text-right">
                    <OpenButton afm={match.afm} onOpen={onOpen} />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          {soleTraders.more && (
            <p className="text-xs text-muted-foreground">
              Υπάρχουν κι άλλες. Ψάξτε με πληρέστερο όνομα.
            </p>
          )}
        </>
      ) : (
        <None />
      )}
    </Section>
  );
}

function roleOf(match: PersonMatch): string {
  const until = match.until && formatDate(match.until);
  return [
    match.roles.join(", ") || null,
    match.share,
    match.current
      ? match.since && `από ${formatDate(match.since)}`
      : `παλαιότερα, έως ${until}`,
    match.byFather && "ταιριάζει μόνο το πατρώνυμο",
  ]
    .filter(Boolean)
    .join(" · ");
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h2 className="text-sm font-medium">{title}</h2>
      {children}
    </section>
  );
}

function None({ children = "Δεν βρέθηκε καμία." }: { children?: ReactNode }) {
  return <p className="text-sm text-muted-foreground">{children}</p>;
}

function NoKey() {
  return (
    <p className="text-sm text-muted-foreground">
      Δεν έγινε αναζήτηση: το ΓΕΜΗ δεν είναι συνδεδεμένο. Χρειάζεται ένα δωρεάν
      κλειδί API.
    </p>
  );
}

function Failed({
  title,
  message,
  onAgain,
}: {
  title: string;
  message: string;
  onAgain: () => void;
}) {
  return (
    <Alert variant="destructive">
      <AlertTitle>{title}</AlertTitle>
      <AlertDescription className="flex flex-col items-start gap-2">
        {message}
        <Again onAgain={onAgain} />
      </AlertDescription>
    </Alert>
  );
}

function Again({ onAgain }: { onAgain: () => void }) {
  return (
    <Button variant="outline" size="sm" onClick={onAgain}>
      Δοκιμάστε ξανά
    </Button>
  );
}

function Stack({ main, below }: { main: string; below: string }) {
  return (
    <div className="flex flex-col gap-0.5">
      <span className="font-medium">{main}</span>
      {below && <span className="text-xs text-muted-foreground">{below}</span>}
    </div>
  );
}

function OpenHead({ className }: { className?: string }) {
  return (
    <TableHead className={cn("w-24", className)}>
      <span className="sr-only">Άνοιγμα</span>
    </TableHead>
  );
}

function OpenButton({
  afm,
  onOpen,
}: {
  afm: string | null;
  onOpen: (afm: string) => void;
}) {
  return (
    afm && (
      <Button variant="outline" size="sm" onClick={() => onOpen(afm)}>
        Επισκόπηση
      </Button>
    )
  );
}
