// A stand-in for the MCP Apps host, for the stories. It answers the tools
// the widget calls from the fixtures, after a pause so the waiting states
// show, and logs links and model-context updates to the Actions panel.

import type { App } from "@modelcontextprotocol/ext-apps";
import { useState } from "react";
import { action } from "storybook/actions";
import { Screen, type View } from "../widget";
import { answer } from "./fixtures";

const PAUSE_MS = 600;

/** The widget showing `view`, with the stand-in host behind it. */
export function Hosted({ view }: { view: View }) {
  const [current, setCurrent] = useState(view);
  const [app] = useState(standInApp);
  return <Screen app={app} view={current} onView={setCurrent} />;
}

function standInApp(): App {
  const host: Pick<
    App,
    | "callServerTool"
    | "openLink"
    | "updateModelContext"
    | "sendMessage"
    | "getHostContext"
    | "getHostCapabilities"
  > = {
    callServerTool: async ({ name, arguments: args = {} }) => {
      action("callServerTool")(name, args);
      await new Promise((resolve) => setTimeout(resolve, PAUSE_MS));
      return answer(name, args);
    },
    openLink: async ({ url }) => {
      action("openLink")(url);
      return {};
    },
    updateModelContext: async (params) => {
      action("updateModelContext")(params);
      return {};
    },
    sendMessage: async (params) => {
      action("sendMessage")(params);
      return {};
    },
    // The theme comes from the toolbar instead (.storybook/preview.tsx).
    getHostContext: () => undefined,
    getHostCapabilities: () => ({
      openLinks: {},
      serverTools: {},
      updateModelContext: { text: {} },
      message: { text: {} },
    }),
  };
  // The widget calls nothing else on the host.
  return host as unknown as App;
}
