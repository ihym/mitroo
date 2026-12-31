// Who owns a company, drawn as a graph: the company at the bottom, its
// owners above it, and above each partner company its own owners. Companies
// open their overview; people end a branch and open a search for their name.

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
import { DataAge, GemiKeyMissing, NothingFound } from "./parts";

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
  app,
  state,
  onOpen,
  onPerson,
  onGroup,
  onRetry,
}: {
  app: App;
  state: OwnershipState;
  onOpen: (afm: string) => void;
  onPerson: (name: string) => void;
  onGroup: () => void;
  onRetry: () => void;
}) {
  if (state.status === "idle" || state.status === "loading") {
    return (
      <div className="flex flex-col gap-2" aria-busy="true">
        <p className="text-xs text-muted-foreground">
          Αναζήτηση των εταιρειών που είναι εταίροι ή μέτοχοι. Το ΓΕΜΗ απαντά σε
          8 ερωτήματα το λεπτό, οπότε ίσως αργήσει.
        </p>
        <Skeleton className="h-56" />
      </div>
    );
  }
  if (state.status === "error") {
    return <Failed message={state.message} onRetry={onRetry} />;
  }
  return (
    <OwnershipResult
      app={app}
      graph={state.graph}
      onOpen={onOpen}
      onPerson={onPerson}
      onGroup={onGroup}
      onRetry={onRetry}
    />
  );
}

/** The graph on its own, when the model asked who owns a company. */
export function OwnershipView({
  app,
  graph,
  onOpen,
  onPerson,
  onGroup,
  onResult,
  back,
}: {
  app: App;
  graph: OwnershipGraph;
  onOpen: (afm: string) => void;
  onPerson: (name: string) => void;
  onGroup: () => void;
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
            {root ? `Ιδιοκτησία: ${root.name}` : `Ιδιοκτησία: ΑΦΜ ${graph.afm}`}
          </h1>
          <p className="flex flex-wrap items-center gap-x-2 text-sm text-muted-foreground tabular-nums">
            <span>ΑΦΜ {graph.afm}</span>
            {root && <span>· ΓΕΜΗ {root.arGemi}</span>}
          </p>
        </div>
        {root && (
          <Button variant="outline" size="sm" onClick={() => onOpen(root.afm)}>
            Επισκόπηση
          </Button>
        )}
      </header>
      <OwnershipResult
        app={app}
        graph={graph}
        onOpen={onOpen}
        onPerson={onPerson}
        onGroup={onGroup}
        onRetry={() => void reload(false)}
      />
      <footer className="flex flex-col gap-2 text-xs text-muted-foreground">
        <DataAge
          asOf={graph.asOf}
          pending={pending}
          onRefresh={() => void reload(true)}
        />
        <p className="text-pretty">
          Πηγή: ΓΕΜΗ (ODC-BY 1.0), σημερινοί εταίροι και μέτοχοι.
        </p>
      </footer>
    </div>
  );
}

function OwnershipResult({
  app,
  graph,
  onOpen,
  onPerson,
  onGroup,
  onRetry,
}: {
  app: App;
  graph: OwnershipGraph;
  onOpen: (afm: string) => void;
  onPerson: (name: string) => void;
  onGroup: () => void;
  onRetry: () => void;
}) {
  const { result } = graph;
  if (result.status === "error") {
    return <Failed message={result.message} onRetry={onRetry} />;
  }
  if (result.status === "no-key") {
    return <GemiKeyMissing app={app} needs="Η ιδιοκτησία χρειάζεται" />;
  }
  if (result.status === "not-found") {
    return (
      <NothingFound
        title="Δεν υπάρχει στο ΓΕΜΗ"
        description="Το Γενικό Εμπορικό Μητρώο δεν έχει εταιρεία με αυτό το ΑΦΜ."
      />
    );
  }
  const { root } = result;
  const group = (
    <Button
      variant="outline"
      size="sm"
      className="self-start"
      onClick={onGroup}
    >
      Συνδεδεμένες εταιρείες
    </Button>
  );
  if (!root.owners.length) {
    return (
      <div className="flex flex-col gap-3">
        <NothingFound
          title="Δεν αναφέρονται εταίροι"
          description={
            /ΑΕ/.test(root.legalType ?? "")
              ? "Το ΓΕΜΗ δεν αναφέρει εταίρους ή μετόχους για αυτή την εταιρεία. Για τις ΑΕ δίνει συνήθως μόνο το Δ.Σ., που φαίνεται στην καρτέλα «Πρόσωπα»."
              : "Το ΓΕΜΗ δεν αναφέρει σημερινούς εταίρους ή μετόχους για αυτή την εταιρεία."
          }
        />
        {group}
      </div>
    );
  }
  const notes = notesOf(root);
  return (
    <div className="flex flex-col gap-3">
      <Graph root={root} onOpen={onOpen} onPerson={onPerson} />
      {group}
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
                  Δοκιμάστε ξανά
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      <p className="text-xs text-pretty text-muted-foreground">
        Οι σημερινοί εταίροι και μέτοχοι όπως τους αναφέρει το ΓΕΜΗ, με το
        ποσοστό όπου το δίνει. Για τις εταιρείες που είναι εταίροι ή μέτοχοι το
        ΓΕΜΗ δεν γράφει ΑΦΜ, οπότε εντοπίστηκαν με την επωνυμία τους. Πατήστε σε
        ένα πρόσωπο για να αναζητήσετε το όνομά του σε άλλες εταιρείες.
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
      <AlertTitle>Το ΓΕΜΗ δεν απάντησε</AlertTitle>
      <AlertDescription className="flex flex-col items-start gap-2">
        {message}
        <Button variant="outline" size="sm" onClick={onRetry}>
          Δοκιμάστε ξανά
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
  onPerson,
}: {
  root: OwnedCompany;
  onOpen: (afm: string) => void;
  onPerson: (name: string) => void;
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
        aria-label={`Ιδιοκτησία: ${root.name}`}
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
          <Node
            key={node.key}
            node={node}
            onOpen={onOpen}
            onPerson={onPerson}
          />
        ))}
      </div>
    </div>
  );
}

function Node({
  node,
  onOpen,
  onPerson,
}: {
  node: Placed;
  onOpen: (afm: string) => void;
  onPerson: (name: string) => void;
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
    ? [owner.share, owner.roles.join(", ") || (isPerson ? "Εταίρος" : null)]
        .filter(Boolean)
        .join(" · ")
    : [company?.legalType, company?.status].filter(Boolean).join(" · ");
  const detail = unresolved
    ? {
        "not-in-gemi": "Δεν υπάρχει στο ΓΕΜΗ",
        several: "Πολλές στο ΓΕΜΗ",
        limit: "Δεν αναζητήθηκε",
        failed: "Χωρίς απάντηση",
      }[unresolved.reason]
    : holder?.kind === "company" && "repeat" in holder
      ? "Εμφανίζεται ήδη"
      : null;
  const inactive =
    company?.status && !isActive(company.status) ? company.status : null;
  const Icon = isPerson ? UserIcon : Building2Icon;
  const label = [
    name,
    relation,
    detail ?? inactive,
    node.below && `στην εταιρεία ${node.below.company?.name ?? ""}`,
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
  // The company asked about is already open; the others open their overview,
  // and a person the companies naming them.
  const action = isPerson
    ? {
        hint: "Αναζήτηση του ονόματος σε άλλες εταιρείες",
        run: () => onPerson(name),
      }
    : afm && owner
      ? { hint: "Άνοιγμα επισκόπησης", run: () => onOpen(afm) }
      : null;
  return action ? (
    <button
      type="button"
      className={cn(
        className,
        "cursor-pointer transition-colors hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none",
      )}
      style={style}
      title={`${label}. ${action.hint}.`}
      aria-label={`${label}. ${action.hint}.`}
      onClick={action.run}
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
            text: "το ΓΕΜΗ δεν έχει εταιρεία με αυτή την επωνυμία, ίσως επειδή η έδρα της είναι στο εξωτερικό.",
          },
        ];
      case "several":
        return [
          {
            key: here,
            name: owner.name,
            text: `${unresolved.candidates.length} εταιρείες στο ΓΕΜΗ έχουν αυτή την επωνυμία και δεν προκύπτει ποια είναι, οπότε η αναζήτηση σταμάτησε εδώ. Ανοίξτε μία για να δείτε:`,
            candidates: unresolved.candidates,
          },
        ];
      case "limit":
        return [
          {
            key: here,
            name: owner.name,
            text: `δεν αναζητήθηκε, επειδή κάθε αναζήτηση φτάνει έως τρία επίπεδα και οκτώ εταιρείες. Για να συνεχίσετε, ανοίξτε την εταιρεία ${company.name}.`,
          },
        ];
      case "failed":
        return [
          {
            key: here,
            name: owner.name,
            text: `το ΓΕΜΗ δεν απάντησε (${unresolved.message}).`,
            retry: true,
          },
        ];
    }
  });
}
