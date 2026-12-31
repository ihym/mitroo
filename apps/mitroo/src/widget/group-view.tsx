// The companies that share people or partner companies with one. GEMI does
// not record groups, so the view says what is shared and leaves it there.

import type { App } from "@modelcontextprotocol/ext-apps";
import { ArrowLeftIcon } from "lucide-react";
import { useState } from "react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { CompanyGroup, GroupFound, RelatedCompany } from "@/shared/group";
import { formatDate, isActive } from "./format";
import { GemiKeyMissing, MoreRows, NothingFound, PAGE } from "./parts";

export function GroupView({
  app,
  group,
  onOpen,
  onAgain,
  back,
}: {
  app: App;
  group: CompanyGroup;
  onOpen: (afm: string) => void;
  /** Searches again, which checks more companies in GEMI. */
  onAgain: () => void;
  back?: { label: string; onBack: () => void };
}) {
  const { result } = group;
  const name = "company" in result ? result.company.name : `ΑΦΜ ${group.afm}`;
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
          Συνδεδεμένες εταιρείες: {name}
        </h1>
        <p className="text-sm text-pretty text-muted-foreground">
          Εταιρείες με κοινούς εταίρους ή διαχειριστές. Το ΓΕΜΗ δεν καταγράφει
          ομίλους.
        </p>
      </header>
      {result.status === "error" ? (
        <Alert variant="destructive">
          <AlertTitle>Η αναζήτηση δεν ολοκληρώθηκε</AlertTitle>
          <AlertDescription className="flex flex-col items-start gap-2">
            {result.message}
            <Again onAgain={onAgain} />
          </AlertDescription>
        </Alert>
      ) : result.status === "no-key" ? (
        <GemiKeyMissing
          app={app}
          needs="Η αναζήτηση συνδεδεμένων εταιρειών χρειάζεται"
        />
      ) : result.status === "not-found" ? (
        <NothingFound
          title="Δεν υπάρχει στο ΓΕΜΗ"
          description="Το Γενικό Εμπορικό Μητρώο δεν έχει εταιρεία με αυτό το ΑΦΜ."
        />
      ) : result.status === "no-people" ? (
        <NothingFound
          title="Δεν αναφέρονται πρόσωπα"
          description="Το ΓΕΜΗ δεν αναφέρει σημερινούς εταίρους ή διαχειριστές για αυτή την εταιρεία, οπότε δεν υπάρχουν ονόματα για αναζήτηση."
        />
      ) : (
        <Found result={result} onOpen={onOpen} onAgain={onAgain} />
      )}
      <footer className="text-xs text-pretty text-muted-foreground">
        Πηγή: ΓΕΜΗ (ODC-BY 1.0).
        {result.status === "found" &&
          ` Οι εταιρείες προς έλεγχο προκύπτουν από ανάγνωση του μητρώου στις ${formatDate(result.peopleAsOf)}. Δεν περιλαμβάνονται ατομικές επιχειρήσεις.`}
      </footer>
    </div>
  );
}

function Found({
  result,
  onOpen,
  onAgain,
}: {
  result: GroupFound;
  onOpen: (afm: string) => void;
  onAgain: () => void;
}) {
  const { checked, possible, full, related, people, peopleLeft } = result;
  const close = related.filter((company) => company.close);
  const single = related.filter((company) => !company.close);
  return (
    <>
      {checked < possible && (
        <Alert>
          <AlertTitle>Δεν ελέγχθηκαν όλες οι εταιρείες</AlertTitle>
          <AlertDescription className="flex flex-col items-start gap-2">
            Στο ΓΕΜΗ {checked === 1 ? "ελέγχθηκε" : "ελέγχθηκαν"}{" "}
            {checked.toLocaleString("el-GR")} από τις{" "}
            {possible.toLocaleString("el-GR")} εταιρείες που ίσως αναφέρουν τα
            ίδια πρόσωπα, πρώτα οι πιο πιθανές.
            {!full && (
              <>
                {" "}
                Αν ψάξετε ξανά σε ένα λεπτό, θα ελεγχθούν περισσότερες.
                <Again onAgain={onAgain} />
              </>
            )}
          </AlertDescription>
        </Alert>
      )}
      <Companies
        title="Με περισσότερα κοινά"
        note="Δύο ή περισσότερα κοινά ονόματα, ή η μία είναι εταίρος στην άλλη."
        companies={close}
        onOpen={onOpen}
      />
      {single.length > 0 && (
        <Companies
          title="Με ένα κοινό όνομα"
          note="Μπορεί να πρόκειται για συνωνυμία."
          companies={single}
          onOpen={onOpen}
        />
      )}
      <p className="text-xs text-pretty text-muted-foreground">
        Αναζητήθηκαν: {people.join(", ")}
        {peopleLeft > 0 && ` και όχι άλλοι ${peopleLeft}`}.
      </p>
    </>
  );
}

function Companies({
  title,
  note,
  companies,
  onOpen,
}: {
  title: string;
  note: string;
  companies: RelatedCompany[];
  onOpen: (afm: string) => void;
}) {
  const [shown, setShown] = useState(PAGE);
  return (
    <section className="flex flex-col gap-2">
      <div className="flex flex-col gap-0.5">
        <h2 className="text-sm font-medium">
          {title} ({companies.length.toLocaleString("el-GR")})
        </h2>
        <p className="text-xs text-muted-foreground">{note}</p>
      </div>
      {companies.length ? (
        <>
          <ul className="flex flex-col divide-y">
            {companies.slice(0, shown).map((company, position) => (
              <li
                // The list never reorders, and a tax ID can be missing.
                key={position}
                className="flex flex-wrap items-start justify-between gap-2 py-3"
              >
                <Company company={company} />
                {company.afm && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => onOpen(company.afm!)}
                  >
                    Επισκόπηση
                  </Button>
                )}
              </li>
            ))}
          </ul>
          {companies.length > PAGE && (
            <MoreRows
              shown={shown}
              read={companies.length}
              total={companies.length}
              onMore={() => setShown(shown + PAGE)}
            />
          )}
        </>
      ) : (
        <p className="text-sm text-muted-foreground">Δεν βρέθηκε καμία.</p>
      )}
    </section>
  );
}

function Company({ company }: { company: RelatedCompany }) {
  const links = [
    ...company.shared.map(({ name, share }) =>
      share ? `${name} (${share})` : name,
    ),
    company.ownership === "owned-by-it" && "Έχει εταίρο την εταιρεία",
    company.ownership === "owns-it" && "Είναι εταίρος στην εταιρεία",
  ].filter(Boolean);
  return (
    <div className="flex min-w-0 flex-1 basis-60 flex-col gap-0.5">
      <span className="font-medium">{company.name}</span>
      <span className="text-xs text-muted-foreground">
        {[company.title, company.activity, company.municipality]
          .filter(Boolean)
          .join(" · ")}
      </span>
      <span className="text-xs">Κοινά: {links.join(", ")}</span>
      {company.status && !isActive(company.status) && (
        <Badge variant="destructive">{company.status}</Badge>
      )}
    </div>
  );
}

function Again({ onAgain }: { onAgain: () => void }) {
  return (
    <Button variant="outline" size="sm" onClick={onAgain}>
      Δοκιμάστε ξανά
    </Button>
  );
}
