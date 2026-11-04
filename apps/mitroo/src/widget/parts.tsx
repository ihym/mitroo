// Pieces every view shares: empty states, paging, and the data-age line.

import { RefreshCwIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@/components/ui/empty";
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
