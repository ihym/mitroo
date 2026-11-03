import { describe, expect, it, vi } from "vitest";
import {
  createDiavgeiaClient,
  diavgeiaBeneficiaries,
  diavgeiaDateWindows,
  diavgeiaReceiverQuery,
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
      "receiverAFM:800863970 AND issueDate:[DT(2025-01-01T00:00:00) TO DT(2025-12-31T23:59:59)]",
    );
  });

  it("rejects a range with only one end", () => {
    expect(() =>
      diavgeiaReceiverQuery({ receiverAfm: "800863970", from: "2025-01-01" }),
    ).toThrow(/both/);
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

describe("createDiavgeiaClient", () => {
  it("fails instead of returning results Diavgeia cut short", async () => {
    const narrowed = {
      ...receiver,
      info: {
        ...receiver.info,
        query:
          "receiverAFM:800863970 AND issueDate:[DT(2025-01-01T00:00:00) TO DT(2025-06-30T23:59:59)]",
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
    expect(new URL(url).searchParams.get("q")).toBe("receiverAFM:800863970");
    expect(result.info.total).toBe(90);
    const [first] = result.decisions;
    expect(first && diavgeiaBeneficiaries(first)[0]).toMatchObject({
      sponsorAFMName: { afm: "800863970" },
      expenseAmount: { currency: "EUR" },
    });
  });
});
