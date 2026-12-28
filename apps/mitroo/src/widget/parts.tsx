// Pieces every view shares: empty states, paging, and the data-age line.

import type { App } from "@modelcontextprotocol/ext-apps";
import { RefreshCwIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@/components/ui/empty";
import { GEMI_KEY_URL } from "@/shared/gemi-key";
import { formatDateTime } from "./format";

export const PAGE = 10;

export function NothingFound({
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

/**
 * What a view shows in GEMI's place while mitroo has no key for it. `needs`
 * opens the sentence, with its verb: "Η ιδιοκτησία χρειάζεται".
 */
export function GemiKeyMissing({ app, needs }: { app: App; needs: string }) {
  return (
    <Empty>
      <EmptyHeader>
        <EmptyTitle>Το ΓΕΜΗ δεν είναι συνδεδεμένο</EmptyTitle>
        <EmptyDescription>
          {needs} ένα δωρεάν κλειδί API του ΓΕΜΗ. Μόλις το ΓΕΜΗ εγκρίνει την
          αίτησή σας, βάλτε το κλειδί ως GEMI_API_KEY στις ρυθμίσεις του mitroo,
          στην εφαρμογή όπου το χρησιμοποιείτε, και επανεκκινήστε την.
        </EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <Button
          variant="outline"
          size="sm"
          onClick={() => void app.openLink({ url: GEMI_KEY_URL })}
        >
          Αίτηση για κλειδί
        </Button>
      </EmptyContent>
    </Empty>
  );
}

export function MoreRows({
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
        {Math.min(shown, read).toLocaleString("el-GR")} από{" "}
        {total.toLocaleString("el-GR")}
        {read < total &&
          ` (διαβάστηκαν τα ${read.toLocaleString("el-GR")} πιο πρόσφατα)`}
      </span>
      {shown < read && (
        <Button variant="outline" size="sm" onClick={onMore}>
          Περισσότερα
        </Button>
      )}
    </div>
  );
}

/** When the data was fetched, with a way to fetch it again. */
export function DataAge({
  asOf,
  pending,
  onRefresh,
}: {
  asOf: string;
  pending: boolean;
  onRefresh: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="tabular-nums">Δεδομένα: {formatDateTime(asOf)}</span>
      <Button variant="ghost" size="sm" disabled={pending} onClick={onRefresh}>
        <RefreshCwIcon data-icon="inline-start" />
        Ανανέωση
      </Button>
    </div>
  );
}
