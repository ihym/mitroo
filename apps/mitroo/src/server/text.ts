/**
 * Upper case without accents, with Latin letters that look Greek read as
 * Greek, so "Σκρουτζ" matches "ΣΚΡΟΎΤΖ" and the register's "ΣKPOYTZ".
 */
export function fold(text: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toUpperCase()
    .replace(/[ABEHIKMNOPTXYZ]/g, (letter) => LOOKALIKES[letter]!)
    .trim();
}

const LOOKALIKES: Record<string, string> = {
  A: "Α",
  B: "Β",
  E: "Ε",
  H: "Η",
  I: "Ι",
  K: "Κ",
  M: "Μ",
  N: "Ν",
  O: "Ο",
  P: "Ρ",
  T: "Τ",
  X: "Χ",
  Y: "Υ",
  Z: "Ζ",
};

const GREEK_IN_LATIN: Record<string, string> = {
  Α: "a",
  Β: "v",
  Γ: "g",
  Δ: "d",
  Ε: "e",
  Ζ: "z",
  Η: "i",
  // A digit, so the "h" rule below cannot touch it.
  Θ: "8",
  Ι: "i",
  Κ: "k",
  Λ: "l",
  Μ: "m",
  Ν: "n",
  Ξ: "x",
  Ο: "o",
  Π: "p",
  Ρ: "r",
  Σ: "s",
  Τ: "t",
  Υ: "i",
  Φ: "f",
  Χ: "x",
  Ψ: "ps",
  Ω: "o",
};

/** Greeklish spellings of one sound, folded to one form, longest first. */
const SOUNDS: [RegExp, string][] = [
  [/th/g, "8"],
  [/ch|kh|ks/g, "x"],
  [/ph/g, "f"],
  [/ou/g, "u"],
  [/ei|oi/g, "i"],
  [/ai/g, "e"],
  [/c/g, "k"],
  [/[hy]/g, "i"],
  [/w/g, "o"],
  [/b/g, "v"],
  [/(.)\1+/g, "$1"],
];

/**
 * How a name reads in Latin letters, so "icon techniki" meets ICON TEXNIKH
 * and "tria con" meets ΤΡΙΑ CON: Greek letters transliterated and Greeklish
 * spellings of one sound made one (χ, ch, kh, x; η, ι, υ, ει, h, y). Latin
 * letters that look Greek are read both ways, as registers use them for
 * either; a match on any reading counts.
 */
export function readings(text: string): string[] {
  const plain = text.normalize("NFD").replace(/\p{M}/gu, "").toUpperCase();
  const asGreek = plain.replace(
    /[ABEHIKMNOPTXYZ]/g,
    (letter) => LOOKALIKES[letter]!,
  );
  return [
    ...new Set(
      [plain, asGreek].map((variant) => {
        // ΟΥ is one sound, not Ο and Υ, which would read as "oi".
        let read = [...variant.replaceAll("ΟΥ", "u")]
          .map((letter) => GREEK_IN_LATIN[letter] ?? letter.toLowerCase())
          .join("")
          .replace(/[^a-z0-9]+/g, " ")
          .trim();
        for (const [spelling, sound] of SOUNDS) {
          read = read.replace(spelling, sound);
        }
        return read;
      }),
    ),
  ];
}

/** Initials as one word: GEMI has ΔΕΗ as "Δ.Ε.Η." and ΕΥΔΑΠ as "Ε.ΥΔ.Α.Π.". */
function joinInitials(name: string): string {
  return name.replace(
    /(?<![\p{L}\p{N}])\p{L}{1,2}(?:\.\p{L}{1,2})+(?![\p{L}\p{N}])/gu,
    // A space, since a word can follow without one: "Κ.Δ.ΔΟΚΙΜΗ".
    (initials) => `${initials.replaceAll(".", "")} `,
  );
}

/** How a company's name sounds, for names typed another way. */
export function nameReadings(name: string): string[] {
  return readings(joinInitials(name));
}

/**
 * A company's name as spelled, only its words: ΔΕΗ and "Δ.Η." sound the same,
 * and over a thousand names in GEMI have a word that sounds like them.
 */
export function nameSpelling(name: string): string {
  return fold(joinInitials(name))
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

const euroFormat = new Intl.NumberFormat("el-GR", {
  style: "currency",
  currency: "EUR",
});

/** An amount as every tool writes it: 1.234,50 €. */
export function euros(amount: number): string {
  return euroFormat.format(amount);
}

export function plural(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? "" : "s"}`;
}
