import { describe, expect, it, vi } from "vite-plus/test";
import {
  createDiavgeiaClient,
  diavgeiaBeneficiaries,
  diavgeiaDateWindows,
  diavgeiaOrganizationMatch,
  isDiavgeiaAda,
  diavgeiaPayer,
  diavgeiaReceiverQuery,
  diavgeiaMoney,
  diavgeiaReceiverShare,
  type DiavgeiaDecision,
} from "./diavgeia";
import receiver from "./fixtures/diavgeia-receiver.json";

describe("diavgeiaReceiverQuery", () => {
  it("searches by receiver tax ID within the given dates", () => {
    expect(
      diavgeiaReceiverQuery({
        receiverAfm: "800863970",
        from: "2025-01-01",
        to: "2025-12-31",
      }),
    ).toBe(
      'receiverAFM:"800863970" AND issueDate:[DT(2025-01-01T00:00:00) TO DT(2025-12-31T23:59:59)]',
    );
  });

  it("quotes a tax ID that starts with 0, which Diavgeia refuses bare", () => {
    expect(diavgeiaReceiverQuery({ receiverAfm: "94019245" })).toBe(
      'receiverAFM:"094019245"',
    );
  });

  it("rejects a range with only one end", () => {
    expect(() =>
      diavgeiaReceiverQuery({ receiverAfm: "800863970", from: "2025-01-01" }),
    ).toThrow(/both/);
  });
});

describe("isDiavgeiaAda", () => {
  it("accepts decision ids with Greek or Latin capitals", () => {
    expect(isDiavgeiaAda("9ΒΨΜ46ΜΠΤΜ-ΔΡΘ")).toBe(true);
    expect(isDiavgeiaAda("9BPM46MPTM-DRT")).toBe(true);
    // Real ones, as long as each body and year makes them.
    for (const ada of ["ΨΕΥΙΩΗ5-ΓΚΖ", "Β41ΓΟΡ1Ι-ΣΨΕ", "Β4ΛΡ1-9ΕΓ"]) {
      expect(isDiavgeiaAda(ada), ada).toBe(true);
    }
    for (const ada of ["4ΙΗΝΕΝ-2", "4ΑΘΓΙ-ΦΡ", "4Α3Π4691ΩΓ-ΨΗ"]) {
      expect(isDiavgeiaAda(ada), ada).toBe(true);
    }
    expect(isDiavgeiaAda("../../etc/passwd")).toBe(false);
    expect(isDiavgeiaAda("9ΒΨΜ46ΜΠΤΜ")).toBe(false);
  });
});

describe("diavgeiaOrganizationMatch", () => {
  it("matches one body's decisions of one type", () => {
    expect(diavgeiaOrganizationMatch("6135", "Β.2.2")).toBe(
      'organizationUid:"6135" AND decisionTypeUid:"Β.2.2"',
    );
  });

  it("refuses values that could change the query", () => {
    expect(() => diavgeiaOrganizationMatch('6135" OR "1')).toThrow();
    expect(() => diavgeiaOrganizationMatch("6135", 'Β" OR x:"1')).toThrow();
  });
});

describe("diavgeiaDateWindows", () => {
  it("splits a year into windows of at most 181 days", () => {
    // Matches what Diavgeia did to longer ranges on 3 November 2026.
    expect(diavgeiaDateWindows("2025-01-01", "2025-12-31")).toEqual([
      { from: "2025-01-01", to: "2025-06-30" },
      { from: "2025-07-01", to: "2025-12-28" },
      { from: "2025-12-29", to: "2025-12-31" },
    ]);
  });
});

describe("diavgeiaPayer", () => {
  it("reads the paying body from the decision's extra fields", () => {
    const [first] = receiver.decisions;
    expect(first && diavgeiaPayer(first)).toMatchObject({ afm: "090071277" });
  });
});

describe("diavgeiaReceiverShare", () => {
  const us = { afm: "800863970", name: "ΔΟΚΙΜΑΣΤΙΚΗ Α.Ε." };
  const them = { afm: "094019245", name: "ΑΛΛΗ Α.Ε." };
  const decision = (
    decisionTypeId: string,
    extraFieldValues: Record<string, unknown>,
  ): DiavgeiaDecision => ({
    ada: "ΑΔΑ",
    subject: "Δοκιμή",
    issueDate: 0,
    organizationId: "1",
    decisionTypeId,
    extraFieldValues,
  });
  const euros = (amount: number) => ({ amount, currency: "EUR" });

  it("sums a payment's entries for the receiver only", () => {
    const payment = decision("Β.2.2", {
      sponsor: [
        { sponsorAFMName: us, expenseAmount: euros(100) },
        { sponsorAFMName: them, expenseAmount: euros(50) },
        {
          sponsorAFMName: { ...us, name: ` ${us.name.replace(" ", "  ")} ` },
          expenseAmount: euros(5),
        },
      ],
    });
    expect(diavgeiaReceiverShare(payment, us.afm)).toEqual({
      names: [us.name, us.name],
      amount: 105,
    });
  });

  it("reads a commitment's budget lines", () => {
    const commitment = decision("Β.1.3", {
      amountWithKae: [{ sponsorAFMName: us, amountWithVAT: 37200 }],
    });
    expect(diavgeiaReceiverShare(commitment, us.afm).amount).toBe(37200);
  });

  it("leaves out an amount that is the receiver's tax ID", () => {
    const amount = Number(us.afm);
    const payment = decision("Β.2.2", {
      sponsor: [
        { sponsorAFMName: us, expenseAmount: euros(amount) },
        { sponsorAFMName: us, expenseAmount: euros(40) },
      ],
    });
    const commitment = decision("Β.1.3", {
      amountWithKae: [{ sponsorAFMName: us, amountWithVAT: amount }],
    });
    const award = decision("Δ.1", { person: [us], awardAmount: euros(amount) });

    expect(diavgeiaReceiverShare(payment, us.afm).amount).toBe(40);
    expect(diavgeiaMoney(payment).amount).toBe(40);
    for (const wrong of [commitment, award]) {
      expect(diavgeiaReceiverShare(wrong, us.afm).amount).toBeNull();
      expect(diavgeiaMoney(wrong)).toEqual({ amount: null, receivers: [us] });
    }
  });

  it("counts an award's total only for a sole contractor", () => {
    const sole = decision("Δ.1", { person: [us], awardAmount: euros(29760) });
    const joint = decision("Δ.1", {
      person: [us, them],
      awardAmount: euros(29760),
    });
    const contract = decision("Γ.3.4", {
      person: [us],
      contractAmount: euros(30000),
    });

    expect(diavgeiaReceiverShare(sole, us.afm).amount).toBe(29760);
    expect(diavgeiaReceiverShare(joint, us.afm)).toEqual({
      names: [us.name],
      amount: null,
    });
    expect(diavgeiaReceiverShare(contract, us.afm).amount).toBe(30000);
  });
});

describe("createDiavgeiaClient", () => {
  it("fails instead of returning results Diavgeia cut short", async () => {
    const narrowed = {
      ...receiver,
      info: {
        ...receiver.info,
        query:
          'receiverAFM:"800863970" AND issueDate:[DT(2025-01-01T00:00:00) TO DT(2025-06-30T23:59:59)]',
      },
    };
    const fetch = vi.fn(async () => Response.json(narrowed));
    const diavgeia = createDiavgeiaClient({ fetch });

    await expect(
      diavgeia.searchByReceiver({
        receiverAfm: "800863970",
        from: "2025-01-01",
        to: "2025-12-31",
      }),
    ).rejects.toThrow(/narrowed/);
  });

  it("parses decisions and their beneficiaries' amounts", async () => {
    const fetch = vi.fn(async () => Response.json(receiver));
    const diavgeia = createDiavgeiaClient({ fetch });

    const result = await diavgeia.searchByReceiver({
      receiverAfm: "800863970",
      size: 2,
    });

    const [url] = fetch.mock.calls[0] as unknown as [string];
    expect(new URL(url).searchParams.get("q")).toBe('receiverAFM:"800863970"');
    expect(result.info.total).toBe(90);
    const [first] = result.decisions;
    expect(first && diavgeiaBeneficiaries(first)[0]).toMatchObject({
      sponsorAFMName: { afm: "800863970" },
      expenseAmount: { currency: "EUR" },
    });
  });

  it("reads every window and page, newest window first", async () => {
    // Decisions per window: the last one is empty, the middle one needs
    // two pages of 500.
    const totals: Record<string, number> = {
      "2025-01-01": 1,
      "2025-07-01": 600,
      "2025-12-29": 0,
    };
    const [decision] = receiver.decisions;
    const fetch = vi.fn(async (input: string | URL | Request) => {
      const params = new URL(String(input)).searchParams;
      const q = params.get("q") ?? "";
      const from = /DT\((\d{4}-\d{2}-\d{2})T00/.exec(q)?.[1] ?? "";
      const page = Number(params.get("page"));
      const total = totals[from] ?? 0;
      const size = Number(params.get("size"));
      const count = Math.max(0, Math.min(size, total - page * size));
      return Response.json({
        info: { query: q, page, size, actualSize: count, total },
        decisions: Array.from({ length: count }, () => decision),
      });
    });
    const diavgeia = createDiavgeiaClient({ fetch });
    const search = {
      receiverAfm: "800863970",
      from: "2025-01-01",
      to: "2025-12-31",
    };

    const all = await diavgeia.listByReceiver(search);
    expect(all).toMatchObject({ total: 601, complete: true });
    expect(all.decisions).toHaveLength(601);
    const [firstUrl] = fetch.mock.calls[0] as unknown as [string];
    expect(new URL(firstUrl).searchParams.get("q")).toContain("2025-12-29");

    const capped = await diavgeia.listByReceiver(search, { maxPages: 2 });
    expect(capped).toMatchObject({ complete: false });
    expect(capped.decisions).toHaveLength(500);
  });
});
