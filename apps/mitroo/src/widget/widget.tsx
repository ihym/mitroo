// The widget hosts render beside every mitroo tool call. It waits for the
// tool result the host pushes and shows the view the result names; opening a
// search result or picking another period calls a tool from the widget.

import { useApp, useHostStyles } from "@modelcontextprotocol/ext-apps/react";
import type { CallToolResult } from "@modelcontextprotocol/client";
import { useState } from "react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Skeleton } from "@/components/ui/skeleton";
import type { CompanyOverview } from "@/shared/overview";
import type { CompanySearch } from "@/shared/search";
import type { TenderSearch } from "@/shared/tenders";
import { CompanyView } from "./company-view";
import { SearchView } from "./search-view";
import { TendersView } from "./tenders-view";

type View =
  | { kind: "waiting"; label?: string }
  | { kind: "search"; search: CompanySearch }
  /** `back` is the search the company was opened from. */
  | { kind: "company"; overview: CompanyOverview; back?: CompanySearch }
  | { kind: "tenders"; search: TenderSearch }
  | { kind: "error"; message: string };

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

  async function openCompany(afm: string, back: CompanySearch) {
    if (!app) return;
    setView({ kind: "waiting", label: `Looking up ΑΦΜ ${afm}…` });
    try {
      const result = await app.callServerTool({
        name: "company_overview",
        arguments: { afm },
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
      {error ? (
        <Failure message={error.message} />
      ) : view.kind === "error" ? (
        <Failure message={view.message} />
      ) : view.kind === "search" ? (
        <SearchView
          search={view.search}
          onOpen={(afm) => void openCompany(afm, view.search)}
        />
      ) : view.kind === "tenders" && app ? (
        <TendersView
          app={app}
          search={view.search}
          onResult={(result) => setView(viewOf(result))}
        />
      ) : view.kind === "company" && app ? (
        <CompanyView
          app={app}
          overview={view.overview}
          onResult={(result) => setView(viewOf(result, view.back))}
          onBack={
            view.back &&
            (() => view.back && setView({ kind: "search", search: view.back }))
          }
        />
      ) : (
        <Waiting label={view.kind === "waiting" ? view.label : undefined} />
      )}
    </main>
  );
}

function viewOf(result: CallToolResult, back?: CompanySearch): View {
  const data = result.structuredContent as
    CompanyOverview | CompanySearch | TenderSearch | undefined;
  if (!result.isError && data?.view === "company") {
    return { kind: "company", overview: data, back };
  }
  if (!result.isError && data?.view === "search") {
    return { kind: "search", search: data };
  }
  if (!result.isError && data?.view === "tenders") {
    return { kind: "tenders", search: data };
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
