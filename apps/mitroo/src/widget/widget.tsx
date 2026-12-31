// The widget hosts render beside every mitroo tool call. It waits for the
// tool result the host pushes and shows the view the result names. Opening a
// company from a list, or picking another period, calls a tool from the
// widget; an opened company keeps a way back to the list it came from.

import type { App } from "@modelcontextprotocol/ext-apps";
import { useApp, useHostStyles } from "@modelcontextprotocol/ext-apps/react";
import type { CallToolResult } from "@modelcontextprotocol/client";
import { useState } from "react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Skeleton } from "@/components/ui/skeleton";
import type { BodyOverview } from "@/shared/body";
import type { CompanyComparison } from "@/shared/compare";
import type { CompanyGroup } from "@/shared/group";
import type { LimitReached } from "@/shared/limit";
import type { CompanyOverview } from "@/shared/overview";
import type { OwnershipGraph } from "@/shared/ownership";
import type { PersonSearch } from "@/shared/person";
import type { CompanySearch } from "@/shared/search";
import type { TenderSearch } from "@/shared/tenders";
import { BodyView } from "./body-view";
import { CompanyView } from "./company-view";
import { CompareView } from "./compare-view";
import { plural } from "./format";
import { GroupView } from "./group-view";
import { OwnershipView } from "./ownership-view";
import { PersonView } from "./person-view";
import { SearchView } from "./search-view";
import { TendersView } from "./tenders-view";

export type View =
  | { kind: "waiting"; label?: string }
  | { kind: "search"; search: CompanySearch }
  | {
      kind: "company";
      overview: CompanyOverview;
      back?: Back;
      /** The tab to show, and the ownership it loaded, coming back to it. */
      tab?: string;
      ownership?: OwnershipGraph;
    }
  | { kind: "ownership"; graph: OwnershipGraph; back?: Back }
  | { kind: "person"; search: PersonSearch; back?: Back }
  | { kind: "group"; group: CompanyGroup; back?: Back }
  | { kind: "compare"; comparison: CompanyComparison }
  | { kind: "body"; overview: BodyOverview }
  | { kind: "tenders"; search: TenderSearch }
  | { kind: "error"; message: string };

/** The list a company was opened from, to return to. */
export interface Back {
  label: string;
  view: View;
}

/** In pixels. */
const PADDING = 16;

export function Widget() {
  const [view, setView] = useState<View>({ kind: "waiting" });
  const { app, error } = useApp({
    appInfo: { name: "mitroo", version: "0.1.0" },
    capabilities: {},
    onAppCreated: (app) => {
      const showInput = (args?: Record<string, unknown>) => {
        if (typeof args?.afm === "string") {
          setView({ kind: "waiting", label: `Αναζήτηση για ΑΦΜ ${args.afm}…` });
        } else if (typeof args?.name === "string") {
          setView({ kind: "waiting", label: `Αναζήτηση για «${args.name}»…` });
        } else if (typeof args?.body === "string") {
          setView({ kind: "waiting", label: `Αναζήτηση φορέα: ${args.body}…` });
        } else if (Array.isArray(args?.afms)) {
          setView({
            kind: "waiting",
            label: `Σύγκριση ${plural(args.afms.length, "εταιρείας", "εταιρειών")}…`,
          });
        } else if (typeof args?.keywords === "string") {
          setView({
            kind: "waiting",
            label: `Αναζήτηση ανοιχτών διαγωνισμών για «${args.keywords}»…`,
          });
        }
      };
      app.ontoolinputpartial = (params) => showInput(params.arguments);
      app.ontoolinput = (params) => showInput(params.arguments);
      app.ontoolresult = (result) => setView(viewOf(result));
      app.ontoolcancelled = () =>
        setView({ kind: "error", message: "Η αναζήτηση ακυρώθηκε." });
    },
  });
  useHostStyles(app, app?.getHostContext());

  return (
    <Screen
      app={app}
      view={error ? { kind: "error", message: error.message } : view}
      onView={setView}
    />
  );
}

/**
 * What the widget shows for a view, given its connection to the host. The
 * stories render it with a stand-in host instead (`stories/host.tsx`).
 */
export function Screen({
  app,
  view,
  onView: setView,
}: {
  app: App | null;
  view: View;
  onView: (view: View) => void;
}) {
  async function openCompany(afm: string, back: Back, year?: number | null) {
    if (!app) return;
    setView({ kind: "waiting", label: `Αναζήτηση για ΑΦΜ ${afm}…` });
    try {
      const result = await app.callServerTool({
        name: "company_overview",
        arguments: { afm, ...(year ? { year } : {}) },
      });
      setView(viewOf(result, back));
      // Tell the model which company the person opened.
      if (!result.isError) {
        void app.updateModelContext({ content: result.content });
      }
    } catch (error) {
      setView({ kind: "error", message: String(error) });
    }
  }

  /**
   * Looks for other companies naming someone a company lists, or for the same
   * name again: each search in a new minute has more companies checked.
   */
  async function openPerson(name: string, back?: Back) {
    if (!app) return;
    setView({ kind: "waiting", label: `Αναζήτηση για «${name}»…` });
    try {
      const result = await app.callServerTool({
        name: "find_person",
        arguments: { name },
      });
      setView(viewOf(result, back));
      if (!result.isError) {
        void app.updateModelContext({ content: result.content });
      }
    } catch (error) {
      setView({ kind: "error", message: String(error) });
    }
  }

  /** Looks for the companies with the same people, or checks more of them. */
  async function openGroup(afm: string, back?: Back) {
    if (!app) return;
    setView({ kind: "waiting", label: "Αναζήτηση συνδεδεμένων εταιρειών…" });
    try {
      const result = await app.callServerTool({
        name: "related_companies",
        arguments: { afm },
      });
      setView(viewOf(result, back));
      if (!result.isError) {
        void app.updateModelContext({ content: result.content });
      }
    } catch (error) {
      setView({ kind: "error", message: String(error) });
    }
  }

  const insets = app?.getHostContext()?.safeAreaInsets;
  return (
    <main
      style={{
        paddingTop: padding(insets?.top),
        paddingRight: padding(insets?.right),
        paddingBottom: padding(insets?.bottom),
        paddingLeft: padding(insets?.left),
      }}
    >
      {view.kind === "error" ? (
        <Failure message={view.message} />
      ) : view.kind === "search" ? (
        <SearchView
          search={view.search}
          onOpen={(afm) =>
            void openCompany(afm, { label: "Αποτελέσματα αναζήτησης", view })
          }
        />
      ) : view.kind === "person" && app ? (
        <PersonView
          app={app}
          search={view.search}
          onAgain={() => void openPerson(view.search.query, view.back)}
          onName={(name) =>
            void openPerson(name, { label: view.search.query, view })
          }
          onOpen={(afm) =>
            void openCompany(afm, { label: view.search.query, view })
          }
          back={
            view.back && {
              label: view.back.label,
              onBack: () => view.back && setView(view.back.view),
            }
          }
        />
      ) : view.kind === "group" && app ? (
        <GroupView
          app={app}
          group={view.group}
          onAgain={() => void openGroup(view.group.afm, view.back)}
          onOpen={(afm) =>
            void openCompany(afm, { label: "Συνδεδεμένες εταιρείες", view })
          }
          back={
            view.back && {
              label: view.back.label,
              onBack: () => view.back && setView(view.back.view),
            }
          }
        />
      ) : view.kind === "compare" && app ? (
        <CompareView
          app={app}
          comparison={view.comparison}
          onResult={(result) => setView(viewOf(result))}
          onOpen={(afm) =>
            void openCompany(
              afm,
              { label: "Σύγκριση", view },
              view.comparison.period.year,
            )
          }
        />
      ) : view.kind === "body" && app ? (
        <BodyView
          app={app}
          overview={view.overview}
          onResult={(result) => setView(viewOf(result))}
          onOpen={(afm) =>
            void openCompany(
              afm,
              { label: "Δημόσιος φορέας", view },
              view.overview.period.year,
            )
          }
        />
      ) : view.kind === "tenders" && app ? (
        <TendersView
          app={app}
          search={view.search}
          onResult={(result) => setView(viewOf(result))}
        />
      ) : view.kind === "ownership" && app ? (
        <OwnershipView
          app={app}
          graph={view.graph}
          onResult={(result) => setView(viewOf(result, view.back))}
          onOpen={(afm) => void openCompany(afm, { label: "Ιδιοκτησία", view })}
          onPerson={(name) =>
            void openPerson(name, { label: "Ιδιοκτησία", view })
          }
          onGroup={() =>
            void openGroup(view.graph.afm, { label: "Ιδιοκτησία", view })
          }
          back={
            view.back && {
              label: view.back.label,
              onBack: () => view.back && setView(view.back.view),
            }
          }
        />
      ) : view.kind === "company" && app ? (
        <CompanyView
          // Going back from one company to another starts the view afresh,
          // on the tab it was left on; a new period keeps it.
          key={view.overview.afm}
          app={app}
          overview={view.overview}
          tab={view.tab}
          ownership={view.ownership}
          onResult={(result) => setView(viewOf(result, view.back))}
          onOpen={(afm, ownership) =>
            void openCompany(afm, {
              label: view.overview.name ?? `ΑΦΜ ${view.overview.afm}`,
              view: { ...view, tab: "ownership", ownership },
            })
          }
          onPerson={(name, tab, ownership) =>
            void openPerson(name, {
              label: view.overview.name ?? `ΑΦΜ ${view.overview.afm}`,
              view: { ...view, tab, ownership },
            })
          }
          onGroup={(ownership) =>
            void openGroup(view.overview.afm, {
              label: view.overview.name ?? `ΑΦΜ ${view.overview.afm}`,
              view: { ...view, tab: "ownership", ownership },
            })
          }
          back={
            view.back && {
              label: view.back.label,
              onBack: () => view.back && setView(view.back.view),
            }
          }
        />
      ) : (
        <Waiting label={view.kind === "waiting" ? view.label : undefined} />
      )}
    </main>
  );
}

/**
 * The widget's own padding, or the host's inset where that is larger. Claude
 * Code sends insets of 0, which must not remove the padding: rows that reach
 * into it, such as the tabs, would overflow and bring up scrollbars.
 */
function padding(inset = 0) {
  return Math.max(PADDING, inset);
}

function viewOf(result: CallToolResult, back?: Back): View {
  const data = result.structuredContent as
    | CompanyOverview
    | CompanySearch
    | CompanyComparison
    | BodyOverview
    | TenderSearch
    | OwnershipGraph
    | PersonSearch
    | CompanyGroup
    | LimitReached
    | undefined;
  if (data?.view === "limit") {
    return { kind: "error", message: limitMessage(data) };
  }
  if (!result.isError) {
    switch (data?.view) {
      case "company":
        return { kind: "company", overview: data, back };
      case "search":
        return { kind: "search", search: data };
      case "compare":
        return { kind: "compare", comparison: data };
      case "body":
        return { kind: "body", overview: data };
      case "tenders":
        return { kind: "tenders", search: data };
      case "ownership":
        return { kind: "ownership", graph: data, back };
      case "person":
        return { kind: "person", search: data, back };
      case "group":
        return { kind: "group", group: data, back };
    }
  }
  const text = result.content?.find((block) => block.type === "text");
  return {
    kind: "error",
    message: text?.type === "text" ? text.text : "Η αναζήτηση απέτυχε.",
  };
}

function limitMessage({ reached, lookups }: LimitReached): string {
  const used =
    reached === "person"
      ? `Χρησιμοποιήσατε τις ${lookups} δωρεάν αναζητήσεις της ημέρας.`
      : "Οι δωρεάν αναζητήσεις της ημέρας, κοινές για όλους, τελείωσαν.";
  return `${used} Ξεκινούν πάλι τα μεσάνυχτα.`;
}

function Waiting({ label }: { label?: string }) {
  return (
    <div className="flex flex-col gap-4" aria-busy="true">
      <div className="flex flex-col gap-2">
        <p className="text-sm text-muted-foreground">
          {label ?? "Αναζήτηση στα μητρώα…"}
        </p>
        <Skeleton className="h-6 w-64" />
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <Skeleton className="h-20" />
        <Skeleton className="h-20" />
        <Skeleton className="h-20" />
      </div>
      <Skeleton className="h-48" />
    </div>
  );
}

function Failure({ message }: { message: string }) {
  return (
    <Alert variant="destructive">
      <AlertTitle>Δεν ήταν δυνατή η φόρτωση</AlertTitle>
      <AlertDescription>{message}</AlertDescription>
    </Alert>
  );
}
