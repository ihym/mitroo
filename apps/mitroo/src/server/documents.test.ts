import { Client } from "@modelcontextprotocol/client";
import { InMemoryTransport } from "@modelcontextprotocol/server";
import { describe, expect, it } from "vitest";
import { createMitrooServer } from "./server";
import { createSources } from "./sources";

/** A minimal PDF with one line of Helvetica text per page. */
function pdf(pages: string[]): Uint8Array<ArrayBuffer> {
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Kids [${pages.map((_, index) => `${3 + index * 2} 0 R`).join(" ")}] /Count ${pages.length} >>`,
  ];
  const font = 3 + pages.length * 2;
  pages.forEach((text, index) => {
    const stream = `BT /F1 12 Tf 20 250 Td (${text}) Tj ET`;
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 300] /Contents ${4 + index * 2} 0 R /Resources << /Font << /F1 ${font} 0 R >> >> >>`,
      `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    );
  });
  objects.push("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");

  let body = "%PDF-1.4\n";
  const offsets = objects.map((object, index) => {
    const offset = body.length;
    body += `${index + 1} 0 obj\n${object}\nendobj\n`;
    return offset;
  });
  const xref = body.length;
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  body += offsets
    .map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`)
    .join("");
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return new TextEncoder().encode(body);
}

const DECISION = "9ΒΨΜ46ΜΠΤΜ-ΔΡΘ";

async function connect() {
  const requested: string[] = [];
  const server = createMitrooServer({
    sources: createSources({
      fetch: async (url) => {
        requested.push(url);
        if (url.endsWith(encodeURIComponent(DECISION))) {
          return new Response(
            pdf(["Payment approved", "Signed by the mayor"]),
            {
              headers: { "content-type": "application/pdf" },
            },
          );
        }
        return new Response("Not found", { status: 404 });
      },
    }),
    widgetHtml: async () => "",
  });
  const [clientTransport, serverTransport] =
    InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  const client = new Client({ name: "test", version: "0.0.0" });
  await client.connect(clientTransport);
  return { client, requested };
}

function text(result: { content?: unknown }): string {
  const [first] = (result.content ?? []) as { text?: string }[];
  return first?.text ?? "";
}

describe("read_document", () => {
  it("returns a decision's text, quoted between markers", async () => {
    const { client, requested } = await connect();

    const result = await client.callTool({
      name: "read_document",
      arguments: { ada: DECISION },
    });

    expect(requested[0]).toBe(
      `https://diavgeia.gov.gr/doc/${encodeURIComponent(DECISION)}`,
    );
    expect(text(result)).toContain("2 pages");
    expect(text(result)).toMatch(
      /<<<document\n--- page 1 ---\nPayment approved\n--- page 2 ---\nSigned by the mayor\ndocument>>>/,
    );
    expect(result.structuredContent).toBeUndefined();
  });

  it("continues from a later page", async () => {
    const { client } = await connect();

    const result = await client.callTool({
      name: "read_document",
      arguments: { ada: DECISION, fromPage: 2 },
    });

    expect(text(result)).not.toContain("Payment approved");
    expect(text(result)).toContain("Pages 2–2 of 2.");
  });

  it("refuses ids that are not decision or act ids", async () => {
    const { client, requested } = await connect();

    const result = await client.callTool({
      name: "read_document",
      arguments: { ada: "../../etc/passwd" },
    });

    expect(result.isError).toBe(true);
    expect(requested).toHaveLength(0);
  });

  it("says so when a register has no such document", async () => {
    const { client } = await connect();

    const result = await client.callTool({
      name: "read_document",
      arguments: { adam: "26SYMV000000001" },
    });

    expect(text(result)).toMatch(/has no document/);
  });
});
