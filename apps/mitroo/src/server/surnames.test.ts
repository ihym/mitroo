import type { GemiCompany } from "@mitroo/sources/gemi";
import { describe, expect, it } from "vite-plus/test";
import {
  decodeSurnames,
  encodeSurnames,
  readSurnames,
  sharedSurnames,
} from "./surnames";

const FIRST_NAMES = ["ΓΕΩΡΓΙΟΣ", "ΜΑΡΙΑ", "ΠΕΤΡΟΣ", "ΕΛΕΝΗ", "ΙΩΑΝΝΗΣ"];

/** Five companies, each naming one person with this surname. */
function five(surname: string, firstNames = FIRST_NAMES): GemiCompany[] {
  return firstNames.map((first, n) => company(n + 1, `${surname} ${first}`));
}

function company(number: number, ...names: string[]): GemiCompany {
  return {
    arGemi: number * 1000,
    coNameEl: `ΕΤΑΙΡΕΙΑ ${number}`,
    persons: names.map((personName) => ({ personName, businessName: null })),
  };
}

describe("which surnames are published", () => {
  it("takes one that five people in five companies share", () => {
    expect(sharedSurnames(five("ΔΟΚΙΜΑΣΤΙΚΟΣ"))).toEqual(["ΔΟΚΙΜΑΣΤΙΚΟΣ"]);
    // GEMI mixes in Latin letters that look Greek.
    expect(sharedSurnames(five("ΔOKIMAΣTIKOΣ"))).toEqual(["ΔΟΚΙΜΑΣΤΙΚΟΣ"]);
    expect(sharedSurnames(five("ΔΟΚΙΜΗ-ΔΕΥΤΕΡΗ"))).toEqual([
      "ΔΟΚΙΜΗ",
      "ΔΕΥΤΕΡΗ",
    ]);
  });

  it.each([
    ["four people", five("ΔΟΚΙΜΑΣΤΙΚΟΣ").slice(1)],
    [
      "a family in one company",
      [company(1, ...FIRST_NAMES.map((first) => `ΔΟΚΙΜΑΣΤΙΚΟΣ ${first}`))],
    ],
    [
      "one person in five companies",
      five(
        "ΔΟΚΙΜΑΣΤΙΚΟΣ",
        Array.from({ length: 5 }, () => "ΓΕΩΡΓΙΟΣ"),
      ),
    ],
    [
      "branches of one company",
      five("ΔΟΚΙΜΑΣΤΙΚΟΣ").map((c, n) => ({ ...c, isBranch: n > 0 })),
    ],
  ])("leaves out the surname of %s", (_who, companies) => {
    expect(sharedSurnames(companies)).toEqual([]);
  });

  it("publishes surnames and nothing else", () => {
    const file = encodeSurnames(sharedSurnames(five("ΔΟΚΙΜΑΣΤΙΚΟΣ")));
    expect(readSurnames(file)).toEqual(["ΔΟΚΙΜΑΣΤΙΚΟΣ"]);
    expect(readSurnames(encodeSurnames([]))).toEqual([]);
  });
});

describe("suggesting a surname", () => {
  const list = decodeSurnames(
    encodeSurnames([
      "ΔΟΚΙΜΑΣΤΙΚΟΣ",
      "ΔΟΚΙΜΑΣΤΑΚΗΣ",
      "ΠΑΡΑΔΕΙΓΜΑΤΙΔΗΣ",
      "ΔΟΚΑΣ",
    ]),
  );

  it.each([
    ["a missing letter", "Δοκιμαστκός Γεώργιος", "ΔΟΚΙΜΑΣΤΙΚΟΣ ΓΕΩΡΓΙΟΣ"],
    ["swapped letters", "Δοκιμασιτκός Γεώργιος", "ΔΟΚΙΜΑΣΤΙΚΟΣ ΓΕΩΡΓΙΟΣ"],
    ["Greeklish", "Paradigmatdis Georgios", "ΠΑΡΑΔΕΙΓΜΑΤΙΔΗΣ GEORGIOS"],
  ])("finds the close one despite %s", (_slip, asked, closest) => {
    expect(list.suggest(asked)[0]).toBe(closest);
  });

  it("never changes the first name, however close to a surname", () => {
    const close = decodeSurnames(encodeSurnames(["ΦΙΛΙΠΠΟΥ", "ΔΟΚΙΜΑΣΤΙΚΟΣ"]));
    expect(close.suggest("Αλλιώτικος Φίλιππος")).toEqual([]);
    expect(close.suggest("Δοκιμαστκός Φίλιππος")).toEqual([
      "ΔΟΚΙΜΑΣΤΙΚΟΣ ΦΙΛΙΠΠΟΣ",
    ]);
  });

  it.each([
    ["spelled as GEMI has it", "Δοκιμαστικός Γεώργιος"],
    ["that sounds the same", "Δοκημαστικώς Γεώργιος"],
    ["like no other", "Αλλιώτικος Γεώργιος"],
    ["too short to tell", "Δοκ Γεώργιος"],
    ["without a first name", "Δοκιμαστκός"],
  ])("suggests nothing for a surname %s", (_kind, asked) => {
    expect(list.suggest(asked)).toEqual([]);
  });
});
