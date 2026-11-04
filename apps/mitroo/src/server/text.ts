/** Upper case without accents, so "Σκρουτζ" matches "ΣΚΡΟΎΤΖ". */
export function fold(text: string): string {
  return text.normalize("NFD").replace(/\p{M}/gu, "").toUpperCase().trim();
}
