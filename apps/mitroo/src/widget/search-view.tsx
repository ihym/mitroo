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
  const source = search.namesDownloading
    ? "Η λίστα με τα ονόματα των εταιρειών κατεβαίνει ακόμα, οπότε εδώ λείπουν εταιρείες. Ψάξτε ξανά σε ένα λεπτό."
    : search.source === "gemi"
      ? `Από το Γενικό Εμπορικό Μητρώο (ΓΕΜΗ).${
          search.longNamesMissing && search.matches.length
            ? " Ίσως λείπουν εταιρείες με πολύ μεγαλύτερη επωνυμία· αν δεν είναι εδώ αυτή που ψάχνετε, γράψτε περισσότερες λέξεις της."
            : search.soleTradersMissing
              ? " Λείπουν οι ατομικές επιχειρήσεις."
              : ""
        }`
      : search.gemiError
        ? "Το ΓΕΜΗ δεν απάντησε εγκαίρως, οπότε εδώ είναι μόνο ανάδοχοι δημόσιων συμβάσεων (ΚΗΜΔΗΣ). Λείπουν οι εταιρείες που δεν έχουν υπογράψει καμία· ψάξτε ξανά αργότερα για ολόκληρο το μητρώο."
        : "Από τους αναδόχους δημόσιων συμβάσεων (ΚΗΜΔΗΣ). Οι εταιρείες που δεν έχουν υπογράψει καμία θα εμφανίζονται μόλις συνδεθεί το ΓΕΜΗ.";
  return (
    <div className="flex flex-col gap-4">
      <header className="flex flex-col gap-1">
        <h1 className="text-lg leading-tight font-semibold text-balance">
          Εταιρείες για «{search.query}»
        </h1>
        <p className="text-sm text-pretty text-muted-foreground">
          {source}
          {search.more &&
            " Ταιριάζουν κι άλλες· γράψτε περισσότερες λέξεις για να τις δείτε."}
        </p>
      </header>
      {search.matches.length ? (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Εταιρεία</TableHead>
              <TableHead className="w-28">ΑΦΜ</TableHead>
              <TableHead className="w-24">
                <span className="sr-only">Άνοιγμα</span>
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
                    Επισκόπηση
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      ) : (
        <Empty>
          <EmptyHeader>
            <EmptyTitle>Δεν βρέθηκε εταιρεία</EmptyTitle>
            <EmptyDescription>
              {search.longNamesMissing
                ? "Γράψτε περισσότερες λέξεις της επωνυμίας, όπως τη γράφει το ΓΕΜΗ."
                : "Δοκιμάστε μικρότερο μέρος της επωνυμίας, με ελληνικά κεφαλαία, όπως τη γράφουν τα μητρώα."}
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      )}
    </div>
  );
}
