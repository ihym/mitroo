import { describe, expect, it, vi } from "vite-plus/test";
import contracts from "./fixtures/kimdis-contracts.json";
import {
  createKimdisClient,
  isKimdisReference,
  kimdisAttachmentUrl,
} from "./kimdis";

describe("createKimdisClient", () => {
  it("posts the criteria and parses contracts with their contractors", async () => {
    const fetch = vi.fn(async () => Response.json(contracts));
    const kimdis = createKimdisClient({ fetch });

    const page = await kimdis.searchContracts(
      { dateFrom: "2026-10-01", dateTo: "2026-10-01" },
      0,
    );

    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toMatch(/\/contract\?page=0$/);
    expect(init.method).toBe("POST");
    expect(JSON.parse(String(init.body))).toEqual({
      dateFrom: "2026-10-01",
      dateTo: "2026-10-01",
    });
    expect(page.totalElements).toBe(1305);
    expect(
      page.content[0]?.contractingDataDetails?.contractingMembersDataList?.[0]
        ?.vatNumber,
    ).toBe("803036380");
  });

  it("treats KIMDIS's 404 for no matches as an empty page", async () => {
    const fetch = vi.fn(async () =>
      Response.json(
        { message: "No contracts found for the given criteria", status: 404 },
        { status: 404 },
      ),
    );
    const kimdis = createKimdisClient({ fetch });

    const page = await kimdis.searchContracts({ vatNumber: "800863970" }, 2);

    expect(page).toMatchObject({ content: [], totalElements: 0, number: 2 });
  });

  it("still fails on any other 404", async () => {
    const fetch = vi.fn(async () => new Response("Not Found", { status: 404 }));
    const kimdis = createKimdisClient({ fetch });

    await expect(
      kimdis.searchContracts({ vatNumber: "1" }),
    ).rejects.toMatchObject({ name: "SourceHttpError", status: 404 });
  });

  it("lists pages until the last one or the page cap", async () => {
    const fetch = vi.fn(async (input: string | URL | Request) => {
      const page = Number(new URL(String(input)).searchParams.get("page"));
      return Response.json({
        ...contracts,
        totalElements: 60,
        totalPages: 2,
        number: page,
        last: page === 1,
      });
    });
    const kimdis = createKimdisClient({ fetch });

    const all = await kimdis.listContracts({ vatNumber: "803036380" });
    expect(all).toMatchObject({ total: 60, complete: true });
    expect(all.contracts).toHaveLength(contracts.content.length * 2);

    const capped = await kimdis.listContracts(
      { vatNumber: "803036380" },
      { maxPages: 1 },
    );
    expect(capped).toMatchObject({ total: 60, complete: false });
  });

  it("refuses date ranges KIMDIS would silently cut", async () => {
    const fetch = vi.fn(async () => Response.json(contracts));
    const kimdis = createKimdisClient({ fetch });

    await expect(
      kimdis.searchContracts({ dateFrom: "2025-01-01", dateTo: "2025-12-31" }),
    ).rejects.toThrow(/one quarter at a time/);
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe("KIMDIS references", () => {
  it("recognises act ids and links each kind to its PDF", () => {
    expect(isKimdisReference("26SYMV017126952")).toBe(true);
    expect(isKimdisReference("26PROC020113355")).toBe(true);
    expect(isKimdisReference("26SYMV0171")).toBe(false);
    expect(kimdisAttachmentUrl("26PROC020113355")).toMatch(
      /\/notice\/attachment\/26PROC020113355$/,
    );
  });
});
