// The widget hosts render beside a company_overview call. It waits for the
// tool result the host pushes, and calls the tool again itself when the
// person picks another period.

import { useApp, useHostStyles } from "@modelcontextprotocol/ext-apps/react";
import type { CallToolResult } from "@modelcontextprotocol/client";
import { useState } from "react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Skeleton } from "@/components/ui/skeleton";
import type { CompanyOverview } from "@/shared/overview";
import { CompanyView } from "./company-view";

type View =
  | { kind: "waiting"; afm?: string }
  | { kind: "ready"; overview: CompanyOverview }
  | { kind: "error"; message: string };

export function Widget() {
  const [view, setView] = useState<View>({ kind: "waiting" });
  const { app, error } = useApp({
    appInfo: { name: "mitroo", version: "0.1.0" },
    capabilities: {},
    onAppCreated: (app) => {
      const showInput = (args?: Record<string, unknown>) => {
        if (typeof args?.afm === "string") {
          setView({ kind: "waiting", afm: args.afm });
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
      ) : view.kind === "ready" && app ? (
        <CompanyView
          app={app}
          overview={view.overview}
          onResult={(result) => setView(viewOf(result))}
        />
      ) : (
        <Waiting afm={view.kind === "waiting" ? view.afm : undefined} />
      )}
    </main>
  );
}

function viewOf(result: CallToolResult): View {
  const overview = result.structuredContent as CompanyOverview | undefined;
  if (!result.isError && overview?.view === "company") {
    return { kind: "ready", overview };
  }
  const text = result.content?.find((block) => block.type === "text");
  return {
    kind: "error",
    message: text?.type === "text" ? text.text : "The lookup failed.",
  };
}

function Waiting({ afm }: { afm?: string }) {
  return (
    <div className="flex flex-col gap-4" aria-busy="true">
      <div className="flex flex-col gap-2">
        <p className="text-sm text-muted-foreground">
          {afm ? `Looking up ΑΦΜ ${afm}…` : "Looking up the company…"}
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
      <AlertTitle>Couldn't load the company</AlertTitle>
      <AlertDescription>{message}</AlertDescription>
    </Alert>
  );
}
