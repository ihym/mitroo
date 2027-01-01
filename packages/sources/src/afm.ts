// Greek tax IDs (ΑΦΜ) are nine digits, the last a check digit over the first
// eight, so most typos can be caught before any register is called.

/**
 * What bodies and GEMI type when there is no tax ID, each with a check digit
 * that matches. Diavgeia has taxis, tax offices and staff wages under
 * 099999999, and GEMI 24 companies (checked 1 January 2027), so what is filed
 * under one belongs to no one in particular.
 */
const FILLERS = ["000000000", "099999999"];

export function isFillerAfm(afm: string): boolean {
  return FILLERS.includes(afm.trim().padStart(9, "0"));
}

/**
 * Returns the nine-digit form of a tax ID, restoring leading zeros and
 * dropping an "EL" VAT prefix, or null when the check digit does not match
 * or it is a filler.
 */
export function normalizeAfm(input: string): string | null {
  const digits = input.replace(/\s/g, "").replace(/^EL/i, "");
  if (!/^\d{1,9}$/.test(digits)) return null;
  const afm = digits.padStart(9, "0");
  if (isFillerAfm(afm)) return null;

  let sum = 0;
  for (let i = 0; i < 8; i++) sum += Number(afm[i]) * 2 ** (8 - i);
  return (sum % 11) % 10 === Number(afm[8]) ? afm : null;
}
