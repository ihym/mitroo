// A fake of ΑΑΔΕ's page and list of debtors for the tests, with one invented
// company on it. Its tax ID fails the checksum, so it can belong to no one:
// a test must never put a real company on a list of debtors.

export const FAKE_DEBTOR_AFM = "099900010";

const HEADINGS = [
  "Α.Φ.Μ.",
  "Στοιχεία Οφειλέτη",
  "Διεύθυνση Έδρας",
  "Τ.Κ., Περιοχή",
  "Βασική οφειλή Δ.Ο.Υ., ΚΕ.Β.ΕΙΣ.,Ελεγκτικά Κέντρα",
  "Βασική οφειλή Τελωνείων",
  "Συνεισπραττόμενα Δημοσίου",
  "Σύνολο Δημοσίου",
  "Βασική οφειλή e-Ε.Φ.Κ.Α.",
  "Συνεισπραττόμενα e-Ε.Φ.Κ.Α.",
  "Σύνολο e-Ε.Φ.Κ.Α.",
  "Παρατηρήσεις",
];
const DEBTOR = [
  FAKE_DEBTOR_AFM,
  "ΔΟΚΙΜΑΣΤΙΚΗ ΟΦΕΙΛΕΤΡΙΑ Α.Ε.",
  "ΔΟΚΙΜΑΣΤΙΚΗ 1",
  "00000 ΔΟΚΙΜΗ",
  "-",
  "-",
  "-",
  "-",
  "160.000,00",
  "40.000,10",
  "200.000,10",
  ".",
];

export function fakeAade(url: string): Response {
  if (!url.includes("/dl_assets/")) {
    return new Response(
      '<a href="/dl_assets/dos/ofeilnp2025_2.html">Νομικά πρόσωπα</a>',
    );
  }
  const row = (cells: string[]) =>
    `<tr>${cells.map((cell) => `<td>${cell}</td>`).join("")}</tr>`;
  return new Response(
    `<h2>με ημερομηνία άντλησης των στοιχείων την 24/06/2025</h2>
     <table>${row(HEADINGS)}${row(DEBTOR)}</table>`,
  );
}
