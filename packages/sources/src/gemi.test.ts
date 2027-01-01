import { describe, expect, it, vi } from "vite-plus/test";
import company from "./fixtures/gemi-company.json";
import { createGemiClient, gemiSearchParams } from "./gemi";

describe("gemiSearchParams", () => {
  it("pads tax IDs to nine digits and joins list filters with commas", () => {
    const params = gemiSearchParams({
      afm: "94012345",
      legalTypes: [1, 2],
      activities: ["63120000", "62010000"],
      isActive: true,
    });

    expect(params.get("afm")).toBe("094012345");
    expect(params.get("legalTypes")).toBe("1,2");
    expect(params.get("activities")).toBe("63120000,62010000");
    expect(params.get("isActive")).toBe("true");
    expect(params.get("resultsSize")).toBe("200");
  });

  it("rejects a search with no filter, which the API refuses", () => {
    expect(() => gemiSearchParams({ offset: 200 })).toThrow(/at least one/);
  });

  it("rejects pages larger than the API allows", () => {
    expect(() => gemiSearchParams({ name: "ΣΚΡΟΥΤΖ", size: 500 })).toThrow(
      RangeError,
    );
  });
});

describe("createGemiClient", () => {
  it("sends the API key header and parses search results", async () => {
    const fetch = vi.fn(async () =>
      Response.json({
        searchMetadata: { totalCount: 1, resultsOffset: 0, resultsSize: "1" },
        searchResults: [company],
      }),
    );
    const gemi = createGemiClient({ apiKey: "test-key", fetch });

    const result = await gemi.searchCompanies({ afm: "800863970" });

    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain("/companies?afm=800863970");
    expect(init.headers).toMatchObject({ api_key: "test-key" });
    expect(result.searchMetadata.resultsSize).toBe(1);
    expect(result.searchResults[0]?.coNameEl).toBe(
      "ΣΚΡΟΥΤΖ ΑΝΩΝΥΜΗ ΕΤΑΙΡΕΙΑ ΥΠΗΡΕΣΙΕΣ ΔΙΑΔΙΚΤΥΟΥ",
    );
    expect(result.searchResults[0]?.persons?.[0]?.role).toBe("Πρόεδρος Δ.Σ.");
  });

  it("leaves a broken record out of a long read, but counts it", async () => {
    const fetch = vi.fn(async () =>
      Response.json({
        searchMetadata: { totalCount: 9, resultsOffset: 0, resultsSize: "2" },
        searchResults: [company, { ...company, coNameEl: null }],
      }),
    );
    const gemi = createGemiClient({ apiKey: "test-key", fetch });

    const page = await gemi.scanCompanies({ legalTypes: [1], offset: 200 });

    expect(page.companies).toHaveLength(1);
    expect(page).toMatchObject({ count: 2, total: 9 });
  });

  it("reads the spaces GEMI puts in a legal entity's person name as none", async () => {
    const fetch = vi.fn(async () => Response.json(company));
    const gemi = createGemiClient({ apiKey: "test-key", fetch });

    const record = await gemi.getCompany(143321901000);

    expect(record?.persons?.[1]).toMatchObject({
      personName: null,
      businessName: "ΔΟΚΙΜΑΣΤΙΚΗ ΜΕΤΟΧΟΣ Α.Ε.",
    });
  });

  it("reads the GEMI number the API sends as a string", async () => {
    const fetch = vi.fn(async () => Response.json(company));
    const gemi = createGemiClient({ apiKey: "test-key", fetch });

    const record = await gemi.getCompany(143321901000);

    expect(company.arGemi).toBe("143321901000");
    expect(record?.arGemi).toBe(143321901000);
    expect(record?.capital?.[0]?.capitalStock).toBe(61165);
  });

  it("keeps a search whose records leave a code's description empty", async () => {
    const fetch = vi.fn(async () =>
      Response.json({
        searchMetadata: { totalCount: 1, resultsOffset: 0, resultsSize: "1" },
        searchResults: [{ ...company, prefecture: { id: 5, descr: null } }],
      }),
    );
    const gemi = createGemiClient({ apiKey: "test-key", fetch });

    const result = await gemi.searchCompanies({ name: "ΣΚΡΟΥΤΖ" });

    expect(result.searchResults[0]?.prefecture?.descr).toBeNull();
  });

  it("reads the municipality GEMI does not know as none", async () => {
    const descr = "Inadequate Info / Inadequate Info";
    const fetch = vi.fn(async () =>
      Response.json({ ...company, municipality: { id: 0, descr } }),
    );
    const gemi = createGemiClient({ apiKey: "test-key", fetch });

    const record = await gemi.getCompany(143321901000);

    expect(record?.municipality?.descr).toBeNull();
  });

  it("treats GEMI's empty 404 as a search without matches", async () => {
    const fetch = vi.fn(async () => new Response("", { status: 404 }));
    const gemi = createGemiClient({ apiKey: "test-key", fetch });

    const result = await gemi.searchCompanies({ name: "ΔΟΚΙΜΑΣΤΙΚΟΣ" });

    expect(result).toMatchObject({
      searchMetadata: { totalCount: 0 },
      searchResults: [],
    });
  });

  it("still fails on any other 404 to a search", async () => {
    const fetch = vi.fn(
      async () => new Response("Cannot GET /companies", { status: 404 }),
    );
    const gemi = createGemiClient({ apiKey: "test-key", fetch });

    await expect(
      gemi.searchCompanies({ name: "ΔΟΚΙΜΑΣΤΙΚΟΣ" }),
    ).rejects.toMatchObject({ name: "SourceHttpError", status: 404 });
  });

  it("returns null for an unknown GEMI number", async () => {
    const fetch = vi.fn(async () => new Response("", { status: 404 }));
    const gemi = createGemiClient({ apiKey: "test-key", fetch });

    await expect(gemi.getCompany(1)).resolves.toBeNull();
  });
});
