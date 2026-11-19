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
