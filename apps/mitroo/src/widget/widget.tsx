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
import type { CompanyOverview } from "@/shared/overview";
import type { OwnershipGraph } from "@/shared/ownership";
import type { CompanySearch } from "@/shared/search";
import type { TenderSearch } from "@/shared/tenders";
import { BodyView } from "./body-view";
import { CompanyView } from "./company-view";
import { CompareView } from "./compare-view";
import { OwnershipView } from "./ownership-view";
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
  | { kind: "compare"; comparison: CompanyComparison }
  | { kind: "body"; overview: BodyOverview }
  | { kind: "tenders"; search: TenderSearch }
  | { kind: "error"; message: string };

/** The list a company was opened from, to return to. */
export interface Back {
  label: string;
  view: View;
}

export function Widget() {
  const [view, setView] = useState<View>({ kind: "waiting" });
  const { app, error } = useApp({
    appInfo: { name: "mitroo", version: "0.1.0" },
    capabilities: {},
    onAppCreated: (app) => {
      const showInput = (args?: Record<string, unknown>) => {
        if (typeof args?.afm === "string") {
          setView({ kind: "waiting", label: `Looking up ΑΦΜ ${args.afm}…` });
        } else if (typeof args?.name === "string") {
          setView({ kind: "waiting", label: `Searching for “${args.name}”…` });
        } else if (typeof args?.body === "string") {
          setView({ kind: "waiting", label: `Looking up ${args.body}…` });
        } else if (Array.isArray(args?.afms)) {
          setView({
            kind: "waiting",
            label: `Comparing ${args.afms.length} companies…`,
          });
        } else if (typeof args?.keywords === "string") {
          setView({
            kind: "waiting",
            label: `Looking for open tenders: “${args.keywords}”…`,
          });
        }
      };
      app.ontoolinputpartial = (params) => showInput(params.arguments);
      app.ontoolinput = (params) => showInput(params.arguments);
      app.ontoolresult = (result) => setView(viewOf(result));
      app.ontoolcancelled = () =>
        setView({ kind: "error", message: "The lookup was cancelled." });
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
    setView({ kind: "waiting", label: `Looking up ΑΦΜ ${afm}…` });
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

  const insets = app?.getHostContext()?.safeAreaInsets;
  return (
    <main
      className="p-4"
      style={{
        paddingTop: insets?.top,
        paddingRight: insets?.right,
        paddingBottom: insets?.bottom,
        paddingLeft: insets?.left,
      }}
    >
      {view.kind === "error" ? (
        <Failure message={view.message} />
      ) : view.kind === "search" ? (
        <SearchView
          search={view.search}
          onOpen={(afm) =>
            void openCompany(afm, { label: "Search results", view })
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
              { label: "Comparison", view },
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
              { label: "Public body", view },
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
          onOpen={(afm) => void openCompany(afm, { label: "Ownership", view })}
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

function viewOf(result: CallToolResult, back?: Back): View {
  const data = result.structuredContent as
    | CompanyOverview
    | CompanySearch
    | CompanyComparison
    | BodyOverview
    | TenderSearch
    | OwnershipGraph
    | undefined;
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
    }
  }
  const text = result.content?.find((block) => block.type === "text");
  return {
    kind: "error",
    message: text?.type === "text" ? text.text : "The lookup failed.",
  };
}

function Waiting({ label }: { label?: string }) {
  return (
    <div className="flex flex-col gap-4" aria-busy="true">
      <div className="flex flex-col gap-2">
        <p className="text-sm text-muted-foreground">
          {label ?? "Looking up the company…"}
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
      <AlertTitle>Couldn't load this</AlertTitle>
      <AlertDescription>{message}</AlertDescription>
    </Alert>
  );
}
