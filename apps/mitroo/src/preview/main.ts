// A minimal MCP Apps host for local work on the widget. It calls a tool on the
// running server the way Claude or ChatGPT would and renders the widget in a
// sandboxed iframe, so a change can be checked without a tunnel or a chat
// client.
// Point it at another server with ?server=http://127.0.0.1:3002/mcp.

import {
  Client,
  StreamableHTTPClientTransport,
} from "@modelcontextprotocol/client";
import {
  AppBridge,
  PostMessageTransport,
} from "@modelcontextprotocol/ext-apps/app-bridge";
import { WIDGET_URI } from "@/shared/widget";

const serverUrl = new URL(
  new URLSearchParams(location.search).get("server") ??
    "http://127.0.0.1:3001/mcp",
);
const form = document.querySelector("form")!;
const frame = document.querySelector<HTMLDivElement>("#frame")!;
const model = document.querySelector<HTMLPreElement>("#model")!;
let client: Promise<Client> | undefined;

function connect(): Promise<Client> {
  client ??= (async () => {
    const mcp = new Client({ name: "mitroo preview", version: "0.0.0" });
    await mcp.connect(new StreamableHTTPClientTransport(serverUrl));
    return mcp;
  })();
  return client;
}

function textOf(content: unknown): string {
  return ((content ?? []) as { type: string; text?: string }[])
    .flatMap((block) => (block.type === "text" ? [block.text ?? ""] : []))
    .join("\n");
}

async function show(
  tool: string,
  args: Record<string, unknown>,
  theme: "light" | "dark",
) {
  document.body.dataset.theme = theme;
  model.textContent = "";
  const mcp = await connect();
  const { contents } = await mcp.readResource({ uri: WIDGET_URI });
  const html = contents[0] && "text" in contents[0] ? contents[0].text : "";

  const iframe = document.createElement("iframe");
  // Scripts only: an opaque origin, as in real hosts.
  iframe.sandbox.add("allow-scripts");
  iframe.srcdoc = html;
  frame.replaceChildren(iframe);

  const bridge = new AppBridge(
    mcp,
    { name: "mitroo preview", version: "0.0.0" },
    {
      openLinks: {},
      serverTools: {},
      logging: {},
      updateModelContext: { text: {} },
    },
    { hostContext: { theme, displayMode: "inline", locale: "el-GR" } },
  );
  bridge.onsizechange = ({ height }) => {
    if (height) iframe.style.height = `${height}px`;
  };
  bridge.onopenlink = async ({ url }) => {
    window.open(url, "_blank", "noopener");
    return {};
  };
  bridge.onupdatemodelcontext = async ({ content }) => {
    model.textContent = `Context update from the widget:\n${textOf(content)}`;
    return {};
  };
  bridge.oninitialized = async () => {
    bridge.sendToolInput({ arguments: args });
    const result = await mcp.callTool({ name: tool, arguments: args });
    model.textContent = textOf(result.content);
    await bridge.sendToolResult(result);
  };
  await bridge.connect(
    new PostMessageTransport(iframe.contentWindow!, iframe.contentWindow!),
  );
}

form.addEventListener("submit", (event) => {
  event.preventDefault();
  const data = new FormData(form);
  const tool = String(data.get("tool"));
  const query = String(data.get("query"));
  const year = String(data.get("year") ?? "");
  const args =
    tool === "find_company"
      ? { name: query }
      : { afm: query, ...(year ? { year: Number(year) } : {}) };
  void show(tool, args, data.get("theme") === "dark" ? "dark" : "light").catch(
    (error: unknown) => {
      model.textContent = String(error);
    },
  );
});
