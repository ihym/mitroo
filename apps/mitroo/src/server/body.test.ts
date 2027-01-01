import { Client } from "@modelcontextprotocol/client";
import {
  EXTENSION_ID,
  RESOURCE_MIME_TYPE,
} from "@modelcontextprotocol/ext-apps/server";
import { InMemoryTransport } from "@modelcontextprotocol/server";
import { describe, expect, it } from "vite-plus/test";
import type { BodyOverview } from "../shared/body";
import { createMitrooServer } from "./server";
import { likelyPerson } from "./body";
import { createSources } from "./sources";

// Made-up bodies and receivers; no real people.
const ORGANIZATIONS = [
  {
    uid: "6135",
    label: "ΔΗΜΟΣ ΔΟΚΙΜΗΣ",
    vatNumber: "997860940",
    category: "MUNICIPALITY",
  },
  {
    uid: "6136",
    label: "ΔΗΜΟΤΙΚΗ ΕΠΙΧΕΙΡΗΣΗ ΥΔΡΕΥΣΗΣ ΔΗΜΟΥ ΔΟΚΙΜΗΣ",
    vatNumber: "090071277",
    supervisorLabel: "ΔΗΜΟΣ ΔΟΚΙΜΗΣ",
  },
  { uid: "7000", label: "ΝΟΣΟΚΟΜΕΙΟ ΔΟΚΙΜΗΣ", vatNumber: "090055634" },
  // A namesake elsewhere, told apart only in brackets, as with Heraklion.
  { uid: "6137", label: "ΔΗΜΟΣ ΔΟΚΙΜΗΣ (ΚΡΗΤΗΣ)", category: "MUNICIPALITY" },
  { uid: "8001", label: "ΟΡΓΑΝΙΣΜΟΣ ΥΛΙΚΩΝ", abbreviation: "Ο. Δ. Υ.Κ." },
  { uid: "8002", label: "ΤΑΜΕΙΟ ΣΧΕΔΙΩΝ", abbreviation: "TSEF" },
  { uid: "8005", label: "ΗΛΕΚΤΡΟΝΙΚΟ ΑΡΧΕΙΟ", abbreviation: "E-Η.Λ.Α.Ρ." },
  { uid: "8003", label: "ΥΔΡΕΥΣΗ ΑΝΩ ΧΩΡΙΟΥ", abbreviation: "Δ.Ε.Υ.Α.Χ." },
  { uid: "8004", label: "ΥΔΡΕΥΣΗ ΚΑΤΩ ΧΩΡΙΟΥ", abbreviation: "ΔΕΥΑΧ" },
];
const SUPPLIER = { afm: "800863970", name: "ΔΟΚΙΜΑΣΤΙΚΗ Α.Ε." };
const OTHER = { afm: "094019245", name: "ΑΛΛΗ ΕΤΑΙΡΕΙΑ" };

function payment(
  ada: string,
  issued: string,
  shares: [typeof SUPPLIER, number][],
  status = "PUBLISHED",
) {
  return {
    ada,
    subject: `Πληρωμή ${ada}`,
    issueDate: Date.parse(`${issued}T00:00:00Z`),
    organizationId: "6135",
    decisionTypeId: "Β.2.2",
    status,
    extraFieldValues: {
      sponsor: shares.map(([party, amount]) => ({
        sponsorAFMName: party,
        expenseAmount: { amount, currency: "EUR" },
      })),
    },
  };
}

const PAYMENTS = [
  payment("ΑΔΑ-1", "2026-10-02", [
    [SUPPLIER, 500],
    [OTHER, 100],
  ]),
  payment("ΑΔΑ-2", "2026-08-20", [[SUPPLIER, 250]]),
  payment("ΑΔΑ-3", "2026-08-21", [[OTHER, 9_000]], "REVOKED"),
];

async function connect({
  elicit,
  payments = PAYMENTS,
}: { elicit?: string; payments?: typeof PAYMENTS } = {}) {
  const queries: string[] = [];
  const server = createMitrooServer({
    sources: createSources({
      fetch: async (url) => {
        const { pathname, searchParams } = new URL(url);
        if (pathname.endsWith("/organizations.json")) {
          return Response.json({ organizations: ORGANIZATIONS });
        }
        const q = searchParams.get("q") ?? "";
        queries.push(q);
        const [, from = "", to = ""] =
          /DT\((\d{4}-\d{2}-\d{2})T.* TO DT\((\d{4}-\d{2}-\d{2})T/.exec(q) ??
          [];
        const decisions = q.includes('organizationUid:"6135"')
          ? payments.filter((entry) => {
              const day = new Date(entry.issueDate).toISOString().slice(0, 10);
              return from <= day && day <= to;
            })
          : [];
        const page = Number(searchParams.get("page"));
        const size = Number(searchParams.get("size"));
        const shown = decisions.slice(page * size, (page + 1) * size);
        return Response.json({
          info: {
            query: q,
            page,
            size,
            actualSize: shown.length,
            total: decisions.length,
          },
          decisions: shown,
        });
      },
    }),
    widgetHtml: async () => "",
    today: () => new Date("2026-11-04T12:00:00Z"),
  });
  const [clientTransport, serverTransport] =
    InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  const client = new Client(
    { name: "test", version: "0.0.0" },
    {
      capabilities: {
        extensions: { [EXTENSION_ID]: { mimeTypes: [RESOURCE_MIME_TYPE] } },
        ...(elicit && { elicitation: { form: {} } }),
      },
    },
  );
  if (elicit) {
    client.setRequestHandler("elicitation/create", async () => ({
      action: "accept",
      content: { uid: elicit },
    }));
  }
  await client.connect(clientTransport);
  return { client, queries };
}

function text(result: { content?: unknown }): string {
  const [first] = (result.content ?? []) as { text?: string }[];
  return first?.text ?? "";
}

describe("public_body", () => {
  it("ranks who a body paid, leaving revoked payments out", async () => {
    const { client, queries } = await connect();

    const result = await client.callTool({
      name: "public_body",
      arguments: { body: "Δήμος Δοκιμής" },
    });

    const overview = result.structuredContent as unknown as BodyOverview;
    expect(overview.body).toMatchObject({ uid: "6135", name: "ΔΗΜΟΣ ΔΟΚΙΜΗΣ" });
    expect(overview.payments).toMatchObject({
      status: "ok",
      read: 2,
      paid: 850,
      receivers: 2,
      top: [
        { afm: SUPPLIER.afm, amount: 750, count: 2 },
        { afm: OTHER.afm, amount: 100, count: 1 },
      ],
    });
    expect(queries[0]).toContain('decisionTypeUid:"Β.2.2"');
    expect(text(result)).toContain(`${SUPPLIER.name} (ΑΦΜ ${SUPPLIER.afm})`);
    // The exact name wins, but the model hears of its namesake.
    expect(text(result)).toContain("ΔΗΜΟΣ ΔΟΚΙΜΗΣ (ΚΡΗΤΗΣ) (uid 6137)");
  });

  it("counts the payments that name no receiver", async () => {
    const { client } = await connect({
      payments: [...PAYMENTS, payment("ΑΔΑ-4", "2026-09-01", [])],
    });
    const result = await client.callTool({
      name: "public_body",
      arguments: { uid: "6135" },
    });
    expect(result.structuredContent).toMatchObject({
      payments: { read: 3, paid: 850, withoutAmount: 1 },
    });
    expect(text(result)).toContain("1 of them name no receiver or amount");
  });

  it("tells apart the receivers filed under a filler tax ID", async () => {
    const filler = (name: string) => ({ afm: "099999999", name });
    const { client } = await connect({
      payments: [
        payment("ΑΔΑ-5", "2026-09-01", [[filler("Δ.Ο.Υ. ΔΟΚΙΜΗΣ"), 40]]),
        payment("ΑΔΑ-6", "2026-09-02", [[filler("ΤΑΞΙ"), 30]]),
      ],
    });
    const result = await client.callTool({
      name: "public_body",
      arguments: { uid: "6135" },
    });
    expect(result.structuredContent).toMatchObject({
      payments: {
        paid: 70,
        receivers: 2,
        top: [
          { afm: null, name: "Δ.Ο.Υ. ΔΟΚΙΜΗΣ", amount: 40 },
          { afm: null, name: "ΤΑΞΙ", amount: 30 },
        ],
      },
    });
    expect(text(result)).not.toContain("099999999");
  });

  it("ranks by every payment of a body that makes thousands", async () => {
    const small = Array.from({ length: 4_000 }, (_, index) =>
      payment(`ΑΔΑ-${index}`, "2026-08-20", [[OTHER, 1]]),
    );
    const { client } = await connect({
      payments: [...small, payment("ΑΔΑ-Τ", "2026-07-01", [[SUPPLIER, 9_000]])],
    });

    const result = await client.callTool({
      name: "public_body",
      arguments: { uid: "6135" },
    });

    const { payments } = result.structuredContent as unknown as BodyOverview;
    expect(payments).toMatchObject({
      complete: true,
      read: 4_001,
      top: [{ afm: SUPPLIER.afm }, { afm: OTHER.afm, amount: 4_000 }],
    });
  });

  it("finds a body whose name has a part in brackets", async () => {
    const { client } = await connect();

    const result = await client.callTool({
      name: "public_body",
      arguments: { body: "Δήμος Δοκιμής Κρήτης" },
    });

    expect(result.structuredContent).toMatchObject({ body: { uid: "6137" } });
  });

  it("finds a body by its tax ID", async () => {
    const { client } = await connect();

    const result = await client.callTool({
      name: "public_body",
      arguments: { body: "090055634" },
    });

    expect(result.structuredContent).toMatchObject({
      body: { uid: "7000" },
    });
  });

  it("finds a body by its abbreviation, however either is written", async () => {
    const { client } = await connect();

    for (const [body, uid] of [
      ["ΟΔΥΚ", "8001"],
      ["Ο.Δ.Υ.Κ.", "8001"],
      ["Ο Δ Υ Κ", "8001"],
      ["odyk", "8001"],
      ["O.D.Y.K.", "8001"],
      // Diavgeia has this one without full stops, and in Latin letters.
      ["Τ.Σ.Ε.Φ.", "8002"],
      ["τσεφ", "8002"],
      // Part of an abbreviation, as people say ΕΦΚΑ for "E-Ε.Φ.Κ.Α.".
      ["ΗΛΑΡ", "8005"],
    ] as const) {
      const result = await client.callTool({
        name: "public_body",
        arguments: { body },
      });
      expect(result.structuredContent, body).toMatchObject({ body: { uid } });
    }
  });

  it("finds a body by its name in Greeklish", async () => {
    const { client } = await connect();

    for (const [body, uid] of [
      ["nosokomeio dokimis", "7000"],
      // Y for υ by its look beside CH for χ by its sound.
      ["ydreysi choriou ano", "8003"],
      // The whole name of one, though others contain it.
      ["dimos dokimis", "6135"],
    ] as const) {
      const result = await client.callTool({
        name: "public_body",
        arguments: { body },
      });
      expect(result.structuredContent, body).toMatchObject({ body: { uid } });
    }
  });

  it("asks which body is meant when two share an abbreviation", async () => {
    const { client } = await connect();

    const result = await client.callTool({
      name: "public_body",
      arguments: { body: "ΔΕΥΑΧ" },
    });

    expect(text(result)).toMatch(/Ask the person which one/);
    expect(text(result)).toContain("uid 8003");
    expect(text(result)).toContain("uid 8004");
  });

  it("asks which body is meant, or lists them with their ids", async () => {
    const asking = await connect({ elicit: "6136" });
    const picked = await asking.client.callTool({
      name: "public_body",
      arguments: { body: "δοκιμης" },
    });
    expect(picked.structuredContent).toMatchObject({ body: { uid: "6136" } });

    const listing = await connect();
    const listed = await listing.client.callTool({
      name: "public_body",
      arguments: { body: "δοκιμης" },
    });
    expect(text(listed)).toMatch(/Ask the person which one/);
    expect(text(listed)).toContain("uid 6136");
  });
});

describe("likelyPerson", () => {
  it("takes a name with no legal form and a personal tax ID for a person", () => {
    expect(likelyPerson("ΔΟΚΙΜΑΣΤΙΚΟΣ ΓΕΩΡΓΙΟΣ", "035370100")).toBe(true);
    expect(likelyPerson("ΔΟΚΙΜΑΣΤΙΚΟΣ ΓΕΩΡΓΙΟΣ ΤΟΥ ΝΙΚΟΛΑΟΥ", null)).toBe(true);
  });

  it("knows firms and public bodies by their form, words or tax ID", () => {
    for (const [name, afm] of [
      ["ΔΟΚΙΜΗ Α.Ε.", "035370100"],
      ["ΔΟΚΙΜΗ ΜΟΝΟΠΡΟΣΩΠΗ ΙΚΕ", null],
      ["Δοκιμή και Σια Ο.Ε.", null],
      ["TEST TRADING LTD", null],
      ["TEST GROUP PLC", null],
      ["ΣΧΟΛΙΚΗ ΕΠΙΤΡΟΠΗ ΔΟΚΙΜΗΣ", null],
      // Named after people, yet an entity, as its tax ID shows.
      ["ΔΟΚΙΜΑΣΤΙΚΟΣ - ΔΟΚΙΜΑΣΤΙΚΗ", "803194930"],
    ] as const) {
      expect(likelyPerson(name, afm), name).toBe(false);
    }
  });
});
