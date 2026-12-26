// A minimal MCP Apps host for local work on the widget. It calls a tool on the
// running server the way Claude or ChatGPT would and renders the widget in a
// sandboxed iframe, so a change can be checked without a tunnel or a chat
// client. It answers form elicitations with a dialog, as a chat client would,
// and negotiates the newest protocol the server offers.
// Point it at another server with ?server=http://127.0.0.1:3002/mcp.

import {
  Client,
  StreamableHTTPClientTransport,
  type ElicitRequestFormParams,
  type ElicitResult,
} from "@modelcontextprotocol/client";
import {
  AppBridge,
  PostMessageTransport,
  RESOURCE_MIME_TYPE,
} from "@modelcontextprotocol/ext-apps/app-bridge";
import { WIDGET_URI } from "@/shared/widget";

const serverUrl = new URL(
  new URLSearchParams(location.search).get("server") ??
    "http://127.0.0.1:3001/mcp",
);
const form = document.querySelector("form")!;
const frame = document.querySelector<HTMLDivElement>("#frame")!;
const model = document.querySelector<HTMLPreElement>("#model")!;
const link = document.querySelector<HTMLParagraphElement>("#link")!;
let client: Promise<Client> | undefined;

const dialog = document.querySelector<HTMLDialogElement>("#elicit")!;

function connect(): Promise<Client> {
  client ??= (async () => {
    const mcp = new Client(
      { name: "mitroo preview", version: "0.0.0" },
      {
        capabilities: {
          elicitation: { form: {} },
          // The MCP Apps extension, so the server sends widget data.
          extensions: {
            "io.modelcontextprotocol/ui": { mimeTypes: [RESOURCE_MIME_TYPE] },
          },
        },
        versionNegotiation: { mode: "auto" },
      },
    );
    mcp.setRequestHandler("elicitation/create", (request) =>
      elicit(request.params as ElicitRequestFormParams),
    );
    await mcp.connect(new StreamableHTTPClientTransport(serverUrl));
    return mcp;
  })();
  return client;
}

interface FieldSchema {
  type?: string;
  title?: string;
  oneOf?: { const: string; title?: string }[];
  enum?: string[];
}

/** Shows a form elicitation as a dialog; closing it without a choice cancels. */
function elicit(params: ElicitRequestFormParams): Promise<ElicitResult> {
  const properties = (params.requestedSchema.properties ?? {}) as Record<
    string,
    FieldSchema
  >;
  const fields = Object.entries(properties).map(([key, schema]) => {
    const label = document.createElement("label");
    label.append(schema.title ?? key);
    const options =
      schema.oneOf?.map((option) => [
        option.const,
        option.title ?? option.const,
      ]) ?? schema.enum?.map((value) => [value, value]);
    let control: HTMLInputElement | HTMLSelectElement;
    if (options) {
      control = document.createElement("select");
      control.append(
        ...options.map(([value, text]) => new Option(text, value)),
      );
    } else {
      control = document.createElement("input");
    }
    control.name = key;
    label.append(control);
    return label;
  });
  dialog.querySelector("#elicit-message")!.textContent = params.message;
  dialog.querySelector("#elicit-fields")!.replaceChildren(...fields);
  dialog.returnValue = "";
  dialog.showModal();

  return new Promise((resolve) => {
    dialog.addEventListener(
      "close",
      () => {
        if (dialog.returnValue !== "accept") {
          resolve({
            action: dialog.returnValue === "decline" ? "decline" : "cancel",
          });
          return;
        }
        const data = new FormData(dialog.querySelector("form")!);
        resolve({
          action: "accept",
          content: Object.fromEntries(
            [...data.entries()].map(([key, value]) => [key, String(value)]),
          ),
        });
      },
      { once: true },
    );
  });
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
      message: { text: {} },
    },
    { hostContext: { theme, displayMode: "inline", locale: "el-GR" } },
  );
  bridge.onsizechange = ({ height }) => {
    if (height) iframe.style.height = `${height}px`;
  };
  // Some browsers, embedded ones especially, open no tab for a script
  // answering the widget's message, only for the person's own click on a
  // link, so the link is shown as well.
  bridge.onopenlink = async ({ url }) => {
    const anchor = link.querySelector("a")!;
    anchor.href = url;
    anchor.textContent = url;
    link.hidden = false;
    window.open(url, "_blank", "noopener");
    return {};
  };
  bridge.onupdatemodelcontext = async ({ content }) => {
    model.textContent = `Context update from the widget:\n${textOf(content)}`;
    return {};
  };
  // A real host would post it to the chat as the person's message.
  bridge.onmessage = async ({ content }) => {
    model.textContent = `Message the widget sent to the chat:\n${textOf(content)}`;
    return {};
  };
  bridge.oninitialized = async () => {
    await bridge.sendToolInput({ arguments: args });
    const result = await mcp.callTool({ name: tool, arguments: args });
    model.textContent = textOf(result.content);
    await bridge.sendToolResult(result);
  };
  await bridge.connect(
    new PostMessageTransport(iframe.contentWindow!, iframe.contentWindow!),
  );
}

/** Arguments to start from for each tool; any tool the server lists works. */
const EXAMPLES: Record<string, Record<string, unknown>> = {
  company_overview: { afm: "800863970" },
  find_company: { name: "ΕΣΩΤΕΡΙΚΟΙ ΕΛΕΓΚΤΕΣ" },
  compare_companies: { afms: ["803036380", "802118429", "801382949"] },
  public_body: { body: "Δήμος Καρδίτσας" },
  read_document: { ada: "Ρ0Χ9469Β7Ξ-Α3Σ" },
  contract_chain: { adam: "25SYMV017116175" },
  open_tenders: { keywords: "καθαρισμ", region: "Κρήτη" },
};

const toolSelect = form.querySelector<HTMLSelectElement>("[name=tool]")!;
const argsInput = form.querySelector<HTMLInputElement>("[name=args]")!;

function fillExample() {
  argsInput.value = JSON.stringify(EXAMPLES[toolSelect.value] ?? {});
}

void connect()
  .then((mcp) => mcp.listTools())
  .then(({ tools }) => {
    // Like a real host, offer only the tools the model may call.
    const forModel = tools.filter((tool) => {
      const visibility = (
        tool._meta?.ui as { visibility?: string[] } | undefined
      )?.visibility;
      return !visibility || visibility.includes("model");
    });
    toolSelect.append(
      ...forModel.map((tool) => new Option(tool.name, tool.name)),
    );
    fillExample();
  })
  .catch((error: unknown) => {
    model.textContent = `Could not reach ${serverUrl}: ${String(error)}`;
  });
toolSelect.addEventListener("change", fillExample);

form.addEventListener("submit", (event) => {
  event.preventDefault();
  const data = new FormData(form);
  let args: Record<string, unknown>;
  try {
    args = JSON.parse(String(data.get("args"))) as Record<string, unknown>;
  } catch {
    model.textContent = "The arguments are not valid JSON.";
    return;
  }
  void show(
    String(data.get("tool")),
    args,
    data.get("theme") === "dark" ? "dark" : "light",
  ).catch((error: unknown) => {
    model.textContent = String(error);
  });
});
