import { describe, expect, it } from "vite-plus/test";
import { commonName, namesAgree } from "./tax-id";

describe("namesAgree", () => {
  it.each([
    ["ΚΩΝ/ΝΟΣ ΔΟΚΙΜΟΠΟΥΛΟΣ", "ΔΟΚΙΜΟΠΟΥΛΟΣ ΚΩΝΣΤΑΝΤΙΝΟΣ ΤΟΥ ΠΕΤΡΟΥ", true],
    ["DOKIMOPOULOS PETROS", "ΠΕΤΡΟΣ ΔΟΚΙΜΟΠΟΥΛΟΣ", true],
    ["WEI JI", "WEI JI TOY HUAI-SHU", true],
    ["ΔΟΚΙΜΟΣ ΚΑΙ ΣΙΑ Ο.Ε.", "ΥΠΟΔΕΙΓΜΑ ΚΑΙ ΣΙΑ Ο.Ε.", false],
  ])("%s and %s: %s", (one, other, agree) => {
    expect(namesAgree(one, other)).toBe(agree);
  });
});

describe("commonName", () => {
  it("takes the commonest spelling when most are of one name", () => {
    const names = new Map([
      ["ΔΟΚΙΜΑΣΤΙΚΗ ΑΕ", 3],
      ["ΔΟΚΙΜΑΣΤΙΚΗ Α.Ε.", 2],
      ["ΤΑΞΙ", 1],
    ]);
    expect(commonName(names)).toBe("ΔΟΚΙΜΑΣΤΙΚΗ ΑΕ");
  });

  it("gives a few when no name stands for most", () => {
    const names = new Map([
      ["ΤΑΞΙ", 4],
      ["Δ.Ο.Υ.", 3],
      ["ΜΙΣΘΟΔΟΣΙΑ", 2],
      ["ΠΡΟΣΩΠΙΚΟ", 1],
    ]);
    expect(commonName(names)).toBe("ΤΑΞΙ / Δ.Ο.Υ. / ΜΙΣΘΟΔΟΣΙΑ / …");
  });
});
