// Greek tax IDs (ΑΦΜ) are nine digits, the last a check digit over the first
// eight, so most typos can be caught before any register is called.

/** Zeros are written where there is no tax ID, though their check digit fits. */
export function isBlankAfm(afm: string): boolean {
  return /^0*$/.test(afm.trim());
}

/**
 * Returns the nine-digit form of a tax ID, restoring leading zeros and
 * dropping an "EL" VAT prefix, or null when the check digit does not match.
 */
export function normalizeAfm(input: string): string | null {
  const digits = input.replace(/\s/g, "").replace(/^EL/i, "");
  if (!/^\d{1,9}$/.test(digits)) return null;
  const afm = digits.padStart(9, "0");
  if (isBlankAfm(afm)) return null;

  let sum = 0;
  for (let i = 0; i < 8; i++) sum += Number(afm[i]) * 2 ** (8 - i);
  return (sum % 11) % 10 === Number(afm[8]) ? afm : null;
}
