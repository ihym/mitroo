import { describe, expect, it } from "vite-plus/test";
import { describeDebts, loadDebts } from "./debts";
import { fakeAade, FAKE_DEBTOR_AFM } from "./fake-aade";
import { createSources } from "./sources";

const sources = () =>
  createSources({ fetch: async (url: string) => fakeAade(url) });

describe("published debts", () => {
  it("gives a listed company's amounts, their date and their source", async () => {
    const debts = await loadDebts(sources(), FAKE_DEBTOR_AFM);

    expect(debts).toMatchObject({
      status: "listed",
      asOf: "2025-06-24",
      state: null,
      efka: { base: 160_000, surcharges: 40_000.1, total: 200_000.1 },
    });
    const text = describeDebts(debts).join("\n");
    expect(text).toContain("figures of 2025-06-24");
    expect(text).toContain("may have been paid or arranged since");
    expect(text).toContain("Source: ΑΑΔΕ, https://www.aade.gr/");
    expect(text).toContain("To e-ΕΦΚΑ (social security): 200.000,10\u00a0€");
    // Nothing published to the State is not a debt of zero.
    expect(text).toContain("To the State: none published");
  });

  it("never says a company that is not listed has no debts", async () => {
    const debts = await loadDebts(sources(), "099900020");

    expect(debts).toMatchObject({ status: "not-listed", asOf: "2025-06-24" });
    expect(describeDebts(debts).join("\n")).toContain(
      "This does not mean it has no debts",
    );
  });

  it("does not look up a natural person's tax ID", async () => {
    let asked = 0;
    const counting = createSources({
      fetch: async (url: string) => {
        asked++;
        return fakeAade(url);
      },
    });

    const debts = await loadDebts(counting, "012345678");

    expect(debts).toEqual({ status: "individual" });
    expect(asked).toBe(0);
  });

  it("downloads the list once for every company asked about", async () => {
    let asked = 0;
    const counting = createSources({
      fetch: async (url: string) => {
        asked++;
        return fakeAade(url);
      },
    });

    await Promise.all([
      loadDebts(counting, FAKE_DEBTOR_AFM),
      loadDebts(counting, "099900020"),
    ]);

    // The page and the list.
    expect(asked).toBe(2);
  });

  it("answers from a saved list without asking ΑΑΔΕ", async () => {
    const list = await sources().debtors();
    const refused = createSources({
      fetch: async () => new Response("", { status: 403 }),
      savedDebtors: async () => list,
    });

    expect(await loadDebts(refused, FAKE_DEBTOR_AFM)).toMatchObject({
      status: "listed",
      asOf: "2025-06-24",
    });
  });

  it("asks again after a failure instead of keeping it", async () => {
    let down = true;
    const flaky = createSources({
      fetch: async (url: string) =>
        down ? new Response("", { status: 404 }) : fakeAade(url),
    });

    expect(await loadDebts(flaky, FAKE_DEBTOR_AFM)).toEqual({
      status: "error",
      message: "ΑΑΔΕ answered HTTP 404",
    });
    down = false;
    expect(await loadDebts(flaky, FAKE_DEBTOR_AFM)).toMatchObject({
      status: "listed",
    });
  });

  it("stops waiting at its deadline", async () => {
    const debts = await loadDebts(
      { debtors: () => new Promise(() => {}) },
      FAKE_DEBTOR_AFM,
      10,
    );

    expect(debts).toEqual({
      status: "error",
      message: "ΑΑΔΕ did not answer within 0.01 seconds",
    });
  });
});
