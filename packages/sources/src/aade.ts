// Client for the list ΑΑΔΕ publishes of legal entities with large overdue
// debts to the State and to e-ΕΦΚΑ. It is a web page, not an API, so parsing
// throws on anything unexpected: a skipped row would read as "not listed", a
// moved column as a debt to the wrong creditor. ΑΑΔΕ allows reuse when it is
// named as the source and the figures are unaltered, so never round them,
// and forbids selling the list. Its lists of violators are not read: most give
// no tax ID, and a match by name could accuse the wrong company.

import { readText, send, type TransportOptions } from "./http";

const SOURCE = "ΑΑΔΕ";
/** The page that links to the current list. */
export const AADE_DEBTORS_PAGE =
  "https://www.aade.gr/exypiretisi-enimerosi/dimosiopoiisi-ofeileton-parabaton/dimosiopoiisi-ofeileton-me-hrei-ano-ton-150000eu";

/** Overdue debts to the State, in euros; null where ΑΑΔΕ prints "-". */
export interface AadeStateDebt {
  /** Base debt to tax offices and audit centres. */
  tax: number | null;
  /** Base debt to customs. */
  customs: number | null;
  /** Συνεισπραττόμενα: surcharges and the like, collected with the debt. */
  surcharges: number | null;
  total: number;
}

/** Overdue debts to e-ΕΦΚΑ, in euros; null where ΑΑΔΕ prints "-". */
export interface AadeEfkaDebt {
  base: number | null;
  surcharges: number | null;
  total: number;
}

export interface AadeDebtor {
  /** The name as ΑΑΔΕ prints it. */
  name: string;
  /** Null when no debt to the State is published, which is not zero debt. */
  state: AadeStateDebt | null;
  /** Null when no debt to e-ΕΦΚΑ is published, which is not zero debt. */
  efka: AadeEfkaDebt | null;
}

export interface AadeDebtorList {
  /** The day the figures were taken, YYYY-MM-DD. */
  asOf: string;
  /** The page a person can check the list from. */
  page: string;
  /** Legal entities by nine-digit tax ID. */
  debtors: Map<string, AadeDebtor>;
}

export type AadeClient = ReturnType<typeof createAadeClient>;

export function createAadeClient(options: TransportOptions = {}) {
  async function get(url: string): Promise<string> {
    const response = await send(
      url,
      { headers: { accept: "text/html" } },
      options,
    );
    return readText(SOURCE, url, response);
  }

  return {
    /**
     * The current list of legal entities, about 7 MB. The list of
     * individuals beside it is never read.
     */
    async getDebtorList(): Promise<AadeDebtorList> {
      // Each publication has a new address, so follow the page's own link.
      const link = /href="(\/dl_assets\/dos\/ofeilnp\w+\.html)"/.exec(
        await get(AADE_DEBTORS_PAGE),
      )?.[1];
      if (!link) {
        throw new Error("ΑΑΔΕ's page no longer links to the list of debtors");
      }
      return parseDebtorList(
        await get(new URL(link, AADE_DEBTORS_PAGE).toString()),
      );
    },
  };
}

/** The table's headings, which fix what each column means. */
const COLUMNS = [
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

/**
 * Reads the whole list, or throws. A row skipped here would read as "this
 * company is not on the list", so anything unexpected is an error.
 */
export function parseDebtorList(html: string): AadeDebtorList {
  const taken = /άντλησης[^<]{0,60}?(\d{2})\/(\d{2})\/(\d{4})/.exec(html);
  if (!taken) throw changed("does not say when its figures were taken");
  if (!/<\/table>/i.test(html)) throw changed("is cut short");

  const [heading = [], ...rows] = [
    ...html.matchAll(/<tr\b[^>]*>(.*?)<\/tr>/gis),
  ].map(([, row = ""]) =>
    [...row.matchAll(/<t[dh]\b[^>]*>(.*?)<\/t[dh]>/gis)].map(([, cell = ""]) =>
      cellText(cell),
    ),
  );
  if (heading.join("|") !== COLUMNS.join("|")) {
    throw changed("has other columns than expected");
  }
  if (!rows.length) throw changed("is empty");

  const debtors = new Map<string, AadeDebtor>();
  for (const cells of rows) {
    const [afm = "", name = ""] = cells;
    if (cells.length !== COLUMNS.length || !/^\d{9}$/.test(afm)) {
      throw changed("has a row that cannot be read");
    }
    const [
      tax = null,
      customs = null,
      stateSurcharges = null,
      state = null,
      base = null,
      efkaSurcharges = null,
      efka = null,
    ] = cells.slice(4, 11).map(amount);
    debtors.set(afm, {
      name,
      state:
        state === null
          ? null
          : { tax, customs, surcharges: stateSurcharges, total: state },
      efka:
        efka === null
          ? null
          : { base, surcharges: efkaSurcharges, total: efka },
    });
  }
  return {
    asOf: `${taken[3]}-${taken[2]}-${taken[1]}`,
    page: AADE_DEBTORS_PAGE,
    debtors,
  };
}

/** An amount written the Greek way, 1.234.567,89; "-" is none published. */
function amount(cell: string): number | null {
  if (cell === "-") return null;
  if (!/^\d{1,3}(\.\d{3})*,\d{2}$/.test(cell)) {
    throw changed("has an amount that cannot be read");
  }
  return Number(cell.replaceAll(".", "").replace(",", "."));
}

const ENTITIES: Record<string, string> = {
  "&nbsp;": " ",
  "&quot;": '"',
  "&#39;": "'",
  "&lt;": "<",
  "&gt;": ">",
  "&amp;": "&",
};

function cellText(cell: string): string {
  return cell
    .replace(/<[^>]*>/g, " ")
    .replace(/&(?:nbsp|quot|#39|lt|gt|amp);/g, (entity) => ENTITIES[entity]!)
    .replace(/\s+/g, " ")
    .trim();
}

function changed(how: string): Error {
  return new Error(`ΑΑΔΕ's list of debtors ${how}, so it was not used`);
}
