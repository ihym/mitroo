import type { App } from "@modelcontextprotocol/ext-apps";
import { renderToString } from "react-dom/server";
import { expect, it } from "vite-plus/test";
import { Screen } from "./widget";

it("keeps its padding when the host's insets are 0, as in Claude Code", () => {
  const app = {
    getHostContext: () => ({
      safeAreaInsets: { top: 40, right: 0, bottom: 0, left: 0 },
    }),
  } as unknown as App;
  const html = renderToString(
    <Screen app={app} view={{ kind: "waiting" }} onView={() => {}} />,
  );
  expect(html).toContain(
    "padding-top:40px;padding-right:16px;padding-bottom:16px;padding-left:16px",
  );
});
