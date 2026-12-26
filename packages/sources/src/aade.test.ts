import { readFileSync } from "node:fs";
import { describe, expect, it } from "vite-plus/test";
import { AADE_DEBTORS_PAGE, createAadeClient, parseDebtorList } from "./aade";

const LIST = readFileSync(
  new URL("./fixtures/aade-debtors.html", import.meta.url),
  "utf8",
);
/** The page links to the list of individuals first. */
const PAGE = `
  <li><a href="/dl_assets/dos/ofeilfp2025_2.html">Φυσικά&nbsp;πρόσωπα</a></li>
  <li><a href="/dl_assets/dos/ofeilnp2025_2.html">Νομικά&nbsp;πρόσωπα</a></li>`;

describe("createAadeClient", () => {
  it("follows the page to the list of legal entities and no other", async () => {
    const urls: string[] = [];
    const aade = createAadeClient({
      fetch: async (url) => {
        urls.push(url);
        return new Response(url === AADE_DEBTORS_PAGE ? PAGE : LIST);
      },
    });

    const list = await aade.getDebtorList();

    expect(urls).toEqual([
      AADE_DEBTORS_PAGE,
      "https://www.aade.gr/dl_assets/dos/ofeilnp2025_2.html",
    ]);
    expect(list.debtors.size).toBe(2);
  });

  it("fails when the page no longer links to the list", async () => {
    const aade = createAadeClient({
      fetch: async () => new Response("Εργασίες συντήρησης"),
    });

    await expect(aade.getDebtorList()).rejects.toThrow(/no longer links/);
  });
});

describe("parseDebtorList", () => {
  it("reads both creditors' amounts, and none published as null", () => {
    const { asOf, debtors } = parseDebtorList(LIST);

    expect(asOf).toBe("2025-06-24");
    expect(debtors.get("099900010")).toEqual({
      name: "ΔΟΚΙΜΗ & ΣΙΑ ΑΝΩΝΥΜΗ ΕΤΑΙΡΕΙΑ",
      state: {
        tax: 1_200_000.5,
        customs: 5_400,
        surcharges: 300_000.25,
        total: 1_505_400.75,
      },
      efka: null,
    });
    expect(debtors.get("099900020")).toEqual({
      name: "ΔΟΚΙΜΑΣΤΙΚΗ Ε.Π.Ε.",
      state: null,
      efka: { base: 160_000, surcharges: 40_000.1, total: 200_000.1 },
    });
  });

  // Each would otherwise read as "this company is not on the list", or give
  // one creditor's debt as another's.
  it.each([
    ["columns move", LIST.replace("Σύνολο Δημοσίου", "Σύνολο"), /columns/],
    ["a row is short", LIST.replace("<td> . </td>", ""), /row/],
    ["a tax ID is not one", LIST.replace("099900020", "—"), /row/],
    ["an amount is odd", LIST.replace("5.400,00", "5,400.00"), /amount/],
    ["it is cut short", LIST.slice(0, LIST.indexOf("</table>")), /cut short/],
    ["it has no date", LIST.replace("24/06/2025", ""), /when/],
    ["it has no rows", LIST.replace(/<tr><td>.*<\/tr>/g, ""), /empty/],
  ])("refuses the list when %s", (_, html, reason) => {
    expect(() => parseDebtorList(html)).toThrow(reason);
  });
});
