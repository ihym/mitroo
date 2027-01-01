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
  TH: "Θ",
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

/** Spellings of one sound in Latin letters, made one, in this order. */
const SOUNDS: [RegExp, string][] = [
  // At the start of a word μπ and ντ sound like b and d.
  [/\bmp/g, "b"],
  [/\bnt/g, "d"],
  [/th/g, "8"],
  [/ch|kh|ks|h/g, "x"],
  [/ph/g, "f"],
  [/ou/g, "u"],
  [/b/g, "v"],
  // αυ and ευ: av, af, au.
  [/(?<=[ae])[fuv]+/g, "v"],
  [/ei|oi/g, "i"],
  [/ai/g, "e"],
  [/c/g, "k"],
  [/y/g, "i"],
  [/w/g, "o"],
  // γχ: gx, nch. γγ and γκ: gg, ng, gk, g.
  [/[gn]x/g, "x"],
  [/n?g[gk]+|n[gk]/g, "g"],
  [/nd/g, "nt"],
  [/(.)\1+/g, "$1"],
];

/**
 * How a name reads in Latin letters, so "icon techniki" meets ICON TEXNIKH
 * and "tria con" meets ΤΡΙΑ CON: Greek letters transliterated and Greeklish
 * spellings of one sound made one (χ, ch, h, x; η, ι, υ, ει, y). Some Latin
 * letters stand for one Greek letter by sound and another by look, so a name
 * with them reads several ways; a match on any reading counts.
 */
export function readings(text: string): string[] {
  const plain = text.normalize("NFD").replace(/\p{M}/gu, "").toUpperCase();
  const byLook = (letters: RegExp) =>
    plain.replace(letters, (letter) => LOOKALIKES[letter]!);
  return [
    ...new Set(
      [
        plain,
        // The register's own mix, "ΣKPOYTZ".
        byLook(/[ABEHIKMNOPTXYZ]/g),
        // Typed by look, "panagiwths": H is η, but P is still π, and TH before
        // a vowel is θ.
        byLook(/TH(?=[AEHIOUWY])|[ABEHIKMNOTXYZ]/g),
        // Typed by sound, "eboriki": μπ within a word. "savas" is the more
        // common, so B is β in the readings above.
        plain.replace(/(?<=\p{L})M?B/gu, "MP"),
      ].map((variant) => {
        let read = [
          ...variant
            // ΟΥ is one sound, not Ο and Υ, which would read as "oi"; the Υ
            // of ΑΥ and ΕΥ sounds like Β or Φ.
            .replaceAll("ΟΥ", "u")
            .replace(/(?<=[ΑΕ])Υ/g, "Β"),
        ]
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
export function joinInitials(name: string): string {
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

/** Endings of Greek nouns and adjectives, folded, the longest first. */
const ENDINGS = /(?:ΕΩΣ|ΕΩΝ|ΕΙΣ|ΟΥΣ|ΩΝ|ΟΥ|ΟΣ|ΟΙ|ΕΣ|ΑΣ|ΗΣ|[ΑΕΗΙΟΥΩ])$/u;
/** Shorter ones would match unrelated words. */
const MIN_STEM = 4;

/**
 * A Greek word without its ending, so that καύσιμα also finds καυσίμων.
 * Other words, and those that would become too short, stay as they are.
 */
export function stem(word: string): string {
  const typed = word.normalize("NFC");
  if (!/^\p{Script=Greek}+$/u.test(typed)) return typed;
  const ending = ENDINGS.exec(fold(typed))?.[0].length ?? 0;
  return typed.length - ending < MIN_STEM
    ? typed
    : typed.slice(0, typed.length - ending);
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
