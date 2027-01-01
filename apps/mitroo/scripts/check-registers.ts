// Asks the real registers for something and opens one document of each, to
// notice when a register changes: the tests answer for the registers, so
// they cannot. Run every night by .github/workflows/check-registers.yml.
// ΑΑΔΕ is not asked, since it refuses GitHub's servers. The hosted mitroo is
// asked too: a register can answer GitHub and refuse Vercel.

import {
  Client,
  StreamableHTTPClientTransport,
} from "@modelcontextprotocol/client";
import { GEMI_STATEMENT_SUBJECTS } from "@mitroo/sources/gemi";
import { SourceHttpError } from "@mitroo/sources/http";
import { type DocumentId, readDocument } from "../src/server/documents";
import { createSources } from "../src/server/sources";

/** ΟΤΕ, which files statements every year and always has public contracts. */
const AFM = "094019245";
const HOSTED = new URL("https://mitroo.potm.dev/mcp");
const RETRY_AFTER_MS = 5 * 60_000;

const gemiApiKey = process.env.GEMI_API_KEY;
if (!gemiApiKey) throw new Error("Set GEMI_API_KEY.");
const sources = createSources({ gemiApiKey });
const day = (ago: number) =>
  new Date(Date.now() - ago * 86_400_000).toISOString().slice(0, 10);
const range = { from: day(60), to: day(0) };

async function open(id: DocumentId | undefined) {
  if (!id) throw new Error("nothing to open");
  const { text } = await readDocument(sources, id);
  if (!text.includes("<<<document") && !text.includes("no text layer")) {
    throw new Error("the document did not open");
  }
}

const checks = {
  async GEMI() {
    const gemi = sources.gemi!;
    const { searchResults } = await gemi.searchCompanies({ afm: AFM });
    const arGemi = searchResults.find((company) => !company.isBranch)?.arGemi;
    if (!arGemi) throw new Error("the company was not found");
    const { decision } = await gemi.getCompanyDocuments(arGemi);
    const kak = decision?.find(
      (filing) =>
        filing.assemblyDecisionUrl &&
        GEMI_STATEMENT_SUBJECTS.has(filing.decisionSubjectID ?? ""),
    )?.kak;
    await open(kak ? { arGemi, kak } : undefined);
  },
  async KIMDIS() {
    const { content } = await sources.kimdis.searchContracts({
      vatNumber: AFM,
      dateFrom: range.from,
      dateTo: range.to,
    });
    await open(content[0] && { adam: content[0].referenceNumber });
  },
  async Diavgeia() {
    const { decisions } = await sources.diavgeia.searchByReceiver({
      receiverAfm: AFM,
      ...range,
    });
    await open(decisions[0] && { ada: decisions[0].ada });
  },
  /** An overview reads every register, and names each that failed. */
  async "hosted mitroo"() {
    const client = new Client({ name: "check-registers", version: "0.0.0" });
    await client.connect(new StreamableHTTPClientTransport(HOSTED));
    try {
      const { content, isError } = await client.callTool({
        name: "company_overview",
        arguments: { afm: AFM },
      });
      const text = content
        .map((part) => (part.type === "text" ? part.text : ""))
        .join("\n");
      if (isError || !text.includes(AFM)) throw new Error("no overview");
      const failed = text.match(/^.*(?=: lookup failed)/gm);
      if (failed) throw new Error(`failed: ${failed.join(", ")}`);
    } finally {
      await client.close();
    }
  },
};

/** What went wrong, without quoting a record: anyone can read the log. */
function reason(error: unknown): string {
  if (error instanceof SourceHttpError) return `HTTP ${error.status}`;
  return error instanceof Error && error.constructor === Error
    ? error.message
    : `failed (${error instanceof Error ? error.name : "unknown error"})`;
}

async function failing(names: string[]): Promise<string[]> {
  const results = await Promise.all(
    names.map(async (name) => {
      try {
        await checks[name as keyof typeof checks]();
        console.log(`✓ ${name}`);
        return [];
      } catch (error) {
        console.log(`✗ ${name}: ${reason(error)}`);
        return [name];
      }
    }),
  );
  return results.flat();
}

let failed = await failing(Object.keys(checks));
if (failed.length) {
  // Registers have short outages; only one that lasts is worth an email.
  await new Promise((resolve) => setTimeout(resolve, RETRY_AFTER_MS));
  failed = await failing(failed);
}
process.exit(failed.length ? 1 : 0);
