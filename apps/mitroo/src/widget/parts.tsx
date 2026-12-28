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

/** What a view shows in GEMI's place while mitroo has no key for it. */
export function GemiKeyMissing({ app, needs }: { app: App; needs: string }) {
  return (
    <Empty>
      <EmptyHeader>
        <EmptyTitle>GEMI is not connected</EmptyTitle>
        <EmptyDescription>
          {needs} a free GEMI API key. Once GEMI approves your application, set
          the key as GEMI_API_KEY in your client's settings for mitroo and
          restart the client.
        </EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <Button
          variant="outline"
          size="sm"
          onClick={() => void app.openLink({ url: GEMI_KEY_URL })}
        >
          Apply for a key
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
      <span className="tabular-nums">Data as of {formatDateTime(asOf)}</span>
      <Button variant="ghost" size="sm" disabled={pending} onClick={onRefresh}>
        <RefreshCwIcon data-icon="inline-start" />
        Refresh
      </Button>
    </div>
  );
}
