// Who owns a company, drawn as a graph: the company at the bottom, its
// owners above it, and above each partner company its own owners. Companies
// open their overview; people end a branch.

import type { App } from "@modelcontextprotocol/ext-apps";
import type { CallToolResult } from "@modelcontextprotocol/client";
import { ArrowLeftIcon, Building2Icon, UserIcon } from "lucide-react";
import { useCallback, useState } from "react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import type { OwnedCompany, Owner, OwnershipGraph } from "@/shared/ownership";
import { cn } from "@/lib/utils";
import { isActive } from "./format";
import { DataAge, NothingFound } from "./parts";

const NODE_WIDTH = 176;
const NODE_HEIGHT = 68;
const GAP_X = 12;
const GAP_Y = 40;

/** The Ownership tab's state: it loads when first opened. */
export type OwnershipState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "ready"; graph: OwnershipGraph }
  | { status: "error"; message: string };

/** The Ownership tab of the company view. */
export function OwnershipPanel({
  state,
  onOpen,
  onRetry,
}: {
  state: OwnershipState;
  onOpen: (afm: string) => void;
  onRetry: () => void;
}) {
  if (state.status === "idle" || state.status === "loading") {
    return (
      <div className="flex flex-col gap-2" aria-busy="true">
        <p className="text-xs text-muted-foreground">
          Following partner companies in GEMI, which answers 8 requests a
          minute, so this can take a while.
        </p>
        <Skeleton className="h-56" />
      </div>
    );
  }
  if (state.status === "error") {
    return <Failed message={state.message} onRetry={onRetry} />;
  }
  return (
    <OwnershipResult graph={state.graph} onOpen={onOpen} onRetry={onRetry} />
  );
}

/** The graph on its own, when the model asked who owns a company. */
export function OwnershipView({
  app,
  graph,
  onOpen,
  onResult,
  back,
}: {
  app: App;
  graph: OwnershipGraph;
  onOpen: (afm: string) => void;
  onResult: (result: CallToolResult) => void;
  back?: { label: string; onBack: () => void };
}) {
  const [pending, setPending] = useState(false);
  const root = graph.result.status === "found" ? graph.result.root : null;

  async function reload(refresh: boolean) {
    setPending(true);
    try {
      onResult(
        await app.callServerTool({
          name: "company_ownership",
          arguments: { afm: graph.afm, ...(refresh ? { refresh } : {}) },
        }),
      );
    } finally {
      setPending(false);
    }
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
            {root ? `Who owns ${root.name}` : `Ownership of ΑΦΜ ${graph.afm}`}
          </h1>
          <p className="flex flex-wrap items-center gap-x-2 text-sm text-muted-foreground tabular-nums">
            <span>ΑΦΜ {graph.afm}</span>
            {root && <span>· ΓΕΜΗ {root.arGemi}</span>}
          </p>
        </div>
        {root && (
          <Button variant="outline" size="sm" onClick={() => onOpen(root.afm)}>
            Open overview
          </Button>
        )}
      </header>
      <OwnershipResult
        graph={graph}
        onOpen={onOpen}
        onRetry={() => void reload(false)}
      />
      <footer className="flex flex-col gap-2 text-xs text-muted-foreground">
        <DataAge
          asOf={graph.asOf}
          pending={pending}
          onRefresh={() => void reload(true)}
        />
        <p className="text-pretty">
          Source: GEMI business register (ODC-BY 1.0), current partners and
          shareholders.
        </p>
      </footer>
    </div>
  );
}

function OwnershipResult({
  graph,
  onOpen,
  onRetry,
}: {
  graph: OwnershipGraph;
  onOpen: (afm: string) => void;
  onRetry: () => void;
}) {
  const { result } = graph;
  if (result.status === "error") {
    return <Failed message={result.message} onRetry={onRetry} />;
  }
  if (result.status === "no-key") {
    return (
      <NothingFound
        title="GEMI is not connected"
        description="Ownership needs a GEMI OpenData API key. Add GEMI_API_KEY to the .env file and restart the server."
      />
    );
  }
  if (result.status === "not-found") {
    return (
      <NothingFound
        title="Not in GEMI"
        description="The business register has no company with this tax ID."
      />
    );
  }
  const { root } = result;
  if (!root.owners.length) {
    return (
      <NothingFound
        title="No partners listed"
        description={
          /ΑΕ/.test(root.legalType ?? "")
            ? "GEMI lists no partners or shareholders for this company. For a public limited company (ΑΕ) it usually lists only the board, which the People tab shows."
            : "GEMI lists no current partners or shareholders for this company."
        }
      />
    );
  }
  const notes = notesOf(root);
  return (
    <div className="flex flex-col gap-3">
      <Graph root={root} onOpen={onOpen} />
      {notes.length > 0 && (
        <ul className="flex flex-col gap-2 text-xs">
          {notes.map((note) => (
            <li key={note.key} className="flex flex-col gap-1">
              <span className="text-pretty">
                <span className="font-medium">{note.name}</span>: {note.text}
              </span>
              {note.candidates && (
                <span className="flex flex-wrap gap-1.5">
                  {note.candidates.map((match) => (
                    <Button
                      key={match.afm}
                      variant="outline"
                      size="xs"
                      className="max-w-full"
                      title={match.detail ?? undefined}
                      onClick={() => onOpen(match.afm)}
                    >
                      <span className="truncate">
                        {match.name}
                        {match.detail && ` · ${match.detail}`}
                      </span>
                    </Button>
                  ))}
                </span>
              )}
              {note.retry && (
                <Button
                  variant="outline"
                  size="xs"
                  className="self-start"
                  onClick={onRetry}
                >
                  Try again
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      <p className="text-xs text-pretty text-muted-foreground">
        Current partners and shareholders as GEMI lists them, and the share
        where it states one. GEMI names a partner company without its tax ID, so
        each is found by its name. People end a branch: their other companies
        are not looked up.
      </p>
    </div>
  );
}

function Failed({
  message,
  onRetry,
}: {
  message: string;
  onRetry: () => void;
}) {
  return (
    <Alert variant="destructive">
      <AlertTitle>GEMI did not answer</AlertTitle>
      <AlertDescription className="flex flex-col items-start gap-2">
        {message}
        <Button variant="outline" size="sm" onClick={onRetry}>
          Try again
        </Button>
      </AlertDescription>
    </Alert>
  );
}

interface Placed {
  key: string;
  x: number;
  y: number;
  /** The node it owns part of; the root has none. */
  below: Placed | null;
  company: OwnedCompany | null;
  owner: Owner | null;
}

/**
 * Lays the tree out with its root at the bottom: each leaf takes the next
 * column and an owned company sits centred under its owners.
 */
function layout(root: OwnedCompany): {
  nodes: Placed[];
  width: number;
  height: number;
} {
  const nodes: Placed[] = [];
  let column = 0;
  let depth = 0;
  const step = NODE_WIDTH + GAP_X;

  function place(
    key: string,
    level: number,
    company: OwnedCompany | null,
    owner: Owner | null,
  ): Placed {
    depth = Math.max(depth, level);
    const node: Placed = { key, x: 0, y: level, below: null, company, owner };
    nodes.push(node);
    const owners = company?.owners ?? [];
    if (!owners.length) {
      node.x = column++ * step;
      return node;
    }
    const above = owners.map((next, index) => {
      const holder = next.holder;
      const child = place(
        `${key}.${index}`,
        level + 1,
        holder.kind === "company" && "found" in holder ? holder.found : null,
        next,
      );
      child.below = node;
      return child;
    });
    node.x = (above[0]!.x + above.at(-1)!.x) / 2;
    return node;
  }

  place("root", 0, root, null);
  const rowHeight = NODE_HEIGHT + GAP_Y;
  for (const node of nodes) node.y = (depth - node.y) * rowHeight;
  return {
    nodes,
    width: column * step - GAP_X,
    height: (depth + 1) * rowHeight - GAP_Y,
  };
}

function Graph({
  root,
  onOpen,
}: {
  root: OwnedCompany;
  onOpen: (afm: string) => void;
}) {
  const { nodes, width, height } = layout(root);
  const rootCentre = nodes[0]!.x + NODE_WIDTH / 2;
  // Stable, so a re-render does not scroll back on someone browsing it.
  const startAtRoot = useCallback(
    (scroller: HTMLDivElement | null) => {
      if (scroller && scroller.scrollWidth > scroller.clientWidth) {
        scroller.scrollLeft = rootCentre - scroller.clientWidth / 2;
      }
    },
    [rootCentre],
  );
  return (
    // Wider than the chat, it scrolls sideways, starting with the company
    // in view; narrower, it is centred. The top padding leaves room for
    // the tags on the top row's edge.
    <div ref={startAtRoot} className="-mx-1 overflow-x-auto px-1 pt-3 pb-1">
      <div
        role="group"
        aria-label={`Who owns ${root.name}`}
        className="relative mx-auto"
        style={{ width, height }}
      >
        <svg
          aria-hidden="true"
          className="absolute inset-0 overflow-visible text-border"
          width={width}
          height={height}
        >
          {nodes.map((node) => {
            if (!node.below) return null;
            const x1 = node.x + NODE_WIDTH / 2;
            const y1 = node.y + NODE_HEIGHT;
            const x2 = node.below.x + NODE_WIDTH / 2;
            const y2 = node.below.y;
            const middle = y2 - GAP_Y / 2;
            return (
              <path
                key={node.key}
                d={`M ${x1} ${y1} V ${middle} H ${x2} V ${y2}`}
                fill="none"
                stroke="currentColor"
                strokeWidth={1.5}
              />
            );
          })}
        </svg>
        {nodes.map((node) => (
          <Node key={node.key} node={node} onOpen={onOpen} />
        ))}
      </div>
    </div>
  );
}

function Node({
  node,
  onOpen,
}: {
  node: Placed;
  onOpen: (afm: string) => void;
}) {
  const { owner, company } = node;
  const holder = owner?.holder;
  const isPerson = holder?.kind === "person";
  const name = company?.name ?? owner?.name ?? "";
  const afm =
    company?.afm ??
    (holder?.kind === "company" && "repeat" in holder
      ? holder.repeat.afm
      : null);
  const unresolved =
    holder?.kind === "company" && "unresolved" in holder
      ? holder.unresolved
      : null;
  // The share first: roles run long and are cut.
  const relation = owner
    ? [owner.share, owner.roles.join(", ") || (isPerson ? "Partner" : null)]
        .filter(Boolean)
        .join(" · ")
    : [company?.legalType, company?.status].filter(Boolean).join(" · ");
  const detail = unresolved
    ? {
        "not-in-gemi": "Not in GEMI",
        several: "Several in GEMI",
        limit: "Not followed",
        failed: "Lookup failed",
      }[unresolved.reason]
    : holder?.kind === "company" && "repeat" in holder
      ? "Shown above"
      : null;
  const inactive =
    company?.status && !isActive(company.status) ? company.status : null;
  const Icon = isPerson ? UserIcon : Building2Icon;
  const label = [
    name,
    relation,
    detail ?? inactive,
    node.below && `of ${node.below.company?.name ?? ""}`,
  ]
    .filter(Boolean)
    .join(", ");

  const content = (
    <>
      <span className="flex w-full min-w-0 items-start gap-1.5">
        <Icon
          aria-hidden="true"
          className="mt-0.5 size-3.5 shrink-0 text-muted-foreground"
        />
        <span className="line-clamp-2 font-medium text-pretty">{name}</span>
      </span>
      <span className="w-full truncate text-muted-foreground">
        {relation || "\u00a0"}
      </span>
      {/* On the top edge, right of where its owners' line comes in. */}
      {(detail ?? inactive) && (
        <span className="absolute -top-2.5 right-2 rounded-full bg-card">
          <Badge variant={detail ? "secondary" : "destructive"}>
            {detail ?? inactive}
          </Badge>
        </span>
      )}
    </>
  );
  const className = cn(
    "absolute flex flex-col justify-between gap-1 rounded-lg border bg-card p-2 text-left text-xs text-card-foreground",
    !owner && "border-primary ring-1 ring-primary",
    isPerson && "bg-muted/50",
    unresolved && "border-dashed",
  );
  const style = {
    left: node.x,
    top: node.y,
    width: NODE_WIDTH,
    height: NODE_HEIGHT,
  };
  // The company asked about is already open; the others open their overview.
  return afm && owner ? (
    <button
      type="button"
      className={cn(
        className,
        "cursor-pointer transition-colors hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none",
      )}
      style={style}
      title={`${label}. Open its overview.`}
      aria-label={`${label}. Open its overview.`}
      onClick={() => onOpen(afm)}
    >
      {content}
    </button>
  ) : (
    <div
      className={className}
      style={style}
      title={label}
      aria-label={label}
      role="note"
    >
      {content}
    </div>
  );
}

interface Note {
  key: string;
  name: string;
  text: string;
  candidates?: { name: string; afm: string; detail: string | null }[];
  retry?: boolean;
}

/** What the graph's dashed nodes cannot say in a word. */
function notesOf(company: OwnedCompany, key = "root"): Note[] {
  return company.owners.flatMap((owner, index): Note[] => {
    const here = `${key}.${index}`;
    const { holder } = owner;
    if (holder.kind === "person") return [];
    if ("found" in holder) return notesOf(holder.found, here);
    if ("repeat" in holder) return [];
    const { unresolved } = holder;
    switch (unresolved.reason) {
      case "not-in-gemi":
        return [
          {
            key: here,
            name: owner.name,
            text: "no company by this name in GEMI, as for one registered abroad.",
          },
        ];
      case "several":
        return [
          {
            key: here,
            name: owner.name,
            text: `${unresolved.candidates.length} companies in GEMI share this name, and nothing tells which one, so it was not followed. Open one to check:`,
            candidates: unresolved.candidates,
          },
        ];
      case "limit":
        return [
          {
            key: here,
            name: owner.name,
            text: `not looked up, as one lookup follows three levels and eight partner companies at most. Open ${company.name} to go further.`,
          },
        ];
      case "failed":
        return [
          {
            key: here,
            name: owner.name,
            text: `GEMI did not answer (${unresolved.message}).`,
            retry: true,
          },
        ];
    }
  });
}
