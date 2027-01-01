// Lists of companies in GEMI by place, activity, legal form, status and
// founding date, for questions that name no company.

import { isUnknownCode } from "@mitroo/sources/gemi";
import type {
  GemiClient,
  GemiMetadataEntry,
  GemiMetadataList,
} from "@mitroo/sources/gemi";
import {
  mainActivity,
  type CompanyFilters,
  type CompanyPage,
} from "./gemi-filters";
import type { Gemi } from "./sources";
import { fold } from "./text";

const PAGE_SIZE = 40;
/** GEMI allows 8 requests a minute, and each brings 200 companies. */
const MAX_LIVE_PAGES = 4;
/** A longer list of codes makes an address GEMI refuses. */
const MAX_LIVE_CODES = 400;
/** No company in GEMI is older. */
const OLDEST = "1800-01-01";
const MAX_NAMED = 60;
const MAX_TEXT = 80;

export interface CompanySearchInput {
  places?: string[];
  activities?: string[];
  legalForms?: string[];
  active?: boolean;
  foundedFrom?: string;
  foundedTo?: string;
}

export interface CompanyListing extends CompanyPage {
  /** What the filters came to, in GEMI's own words. */
  scope: string[];
  /** Whether a place was asked for, and only active companies. */
  placed: boolean;
  active: boolean;
  page: number;
}

/**
 * Turns names into GEMI's ids and asks for the companies. A string says what
 * was not understood, for the model to put right.
 */
export async function listCompanies(
  gemi: Pick<Gemi, "listMetadata" | "listCompanies">,
  input: CompanySearchInput,
  page: number,
  today: string,
): Promise<CompanyListing | string> {
  const filters: CompanyFilters = {
    municipalities: [],
    activities: input.activities ?? [],
    legalTypes: [],
    active: null,
    founded:
      input.foundedFrom || input.foundedTo
        ? { from: input.foundedFrom ?? OLDEST, to: input.foundedTo ?? today }
        : null,
  };
  const scope: string[] = [];

  if (input.places?.length) {
    const municipalities = await gemi.listMetadata("municipalities");
    const prefectures = (await gemi.listMetadata("prefectures")).filter(
      // Four old ones have none, and companies there are filed under both the
      // old and the new: ΑΘΗΝΩΝ has 12,000 active and ΑΤΤΙΚΗΣ 347,000.
      ({ id }) =>
        !isUnknownCode(id) && municipalities.some((entry) => isIn(entry, id)),
    );
    const names: string[] = [];
    for (const place of input.places) {
      const found = findPlace(place, prefectures, municipalities);
      if ("close" in found) {
        return `GEMI has no prefecture or municipality "${place}". ${
          found.close.length ? `Close to it: ${named(found.close)}. ` : ""
        }Its prefectures: ${named(prefectures)}. A region is several prefectures: give them all.`;
      }
      filters.municipalities.push(
        ...found.municipalities.map(({ id }) => Number(id)),
      );
      names.push(found.name);
    }
    scope.push(`in ${names.join(" or ")}`);
  }
  if (filters.activities.length) {
    scope.push(`with main activity ${filters.activities.join(" or ")}…`);
  }
  if (input.legalForms?.length) {
    const forms = (await gemi.listMetadata("legalTypes")).filter(
      ({ id }) => !isUnknownCode(id),
    );
    const plain = (text: string) => fold(text).replace(/[^\p{L}]/gu, "");
    for (const asked of input.legalForms) {
      const form = forms.find(({ descr }) => plain(descr) === plain(asked));
      if (!form) return `GEMI has no legal form "${asked}": ${named(forms)}.`;
      filters.legalTypes.push(Number(form.id));
    }
    scope.push(`of legal form ${input.legalForms.join(" or ")}`);
  }
  if (input.active !== undefined) {
    filters.active = input.active;
    scope.push(input.active ? "active" : "not active");
  }
  if (filters.founded) {
    if (filters.founded.from > filters.founded.to) {
      return "foundedFrom must not be after foundedTo.";
    }
    scope.push(
      input.foundedFrom
        ? `founded ${filters.founded.from} to ${filters.founded.to}`
        : `founded by ${filters.founded.to}`,
    );
  }
  const found = await gemi.listCompanies(filters, {
    offset: (page - 1) * PAGE_SIZE,
    size: PAGE_SIZE,
  });
  return {
    ...found,
    scope,
    page,
    placed: Boolean(input.places?.length),
    active: input.active === true,
  };
}

function named(entries: GemiMetadataEntry[]): string {
  return entries
    .slice(0, MAX_NAMED)
    .map(({ descr }) => descr)
    .join(", ");
}

/** GEMI sends its ids as text in one list and as numbers in another. */
function isIn(municipality: GemiMetadataEntry, prefecture: string | number) {
  return String(municipality.prefectureId) === String(prefecture);
}

/** What the genitive adds to a feminine, a neuter in -ο and one in -ι. */
const GENITIVE = ["", "Σ", "Υ", "ΟΥ"];

/**
 * GEMI has places in the genitive, "ΧΙΟΥ", and people say Χίος. A name that
 * is both is taken as the prefecture, unless it is asked for as a
 * municipality (Δήμος Χίου). Endings are only dropped when nothing else fits,
 * since Ηράκλειο and Ηράκλεια, or Θέρμη and Θέρμο, differ in nothing else. A prefecture is all its municipalities, which
 * nearly every active company has.
 */
function findPlace(
  place: string,
  prefectures: GemiMetadataEntry[],
  municipalities: GemiMetadataEntry[],
):
  | { name: string; municipalities: GemiMetadataEntry[] }
  | { close: GemiMetadataEntry[] } {
  const [, kind = "", name = ""] =
    /^(ΔΗΜ\p{L}+ |ΝΟΜ\p{L}+ |Π\.?Ε\.? )?(.*)$/su.exec(fold(place)) ?? [];
  // A municipality is listed as "ΧΙΟΥ / ΧΙΟΥ", with its prefecture second.
  const nameOf = ({ descr }: GemiMetadataEntry) =>
    fold(descr.split("/")[0] ?? "");
  const isMunicipality = kind.startsWith("ΔΗΜ");
  for (const fits of [
    (entry: string) => GENITIVE.some((ending) => entry === name + ending),
    (entry: string) => stems(entry) === stems(name),
  ]) {
    const prefecture =
      !isMunicipality && prefectures.find((entry) => fits(nameOf(entry)));
    if (prefecture) {
      return {
        name: `prefecture ${prefecture.descr}`,
        municipalities: municipalities.filter((entry) =>
          isIn(entry, prefecture.id),
        ),
      };
    }
    const found =
      kind && !isMunicipality
        ? []
        : municipalities.filter((entry) => fits(nameOf(entry)));
    if (found.length) {
      return { name: `municipality ${named(found)}`, municipalities: found };
    }
  }
  return {
    close: [...prefectures, ...municipalities].filter((entry) =>
      nameOf(entry).startsWith(stems(name)),
    ),
  };
}

/** Each word without its case ending: Χανιά and Χανίων are both ΧΑΝΙ. */
function stems(name: string): string {
  return name
    .split(/[^\p{L}]+/u)
    .filter(Boolean)
    .map((word) =>
      word.replace(/(?<=..)(ΕΩΣ|ΟΣ|ΟΥ|ΟΙ|ΩΝ|ΩΣ|ΑΣ|ΗΣ|ΕΣ|Α|Η|Ο|Υ|Σ)$/u, ""),
    )
    .join(" ");
}

/**
 * The same search on GEMI itself, which has no founding dates or main
 * activities to search by: it reads companies latest first, and checks them.
 */
export async function listLiveCompanies(
  gemi: Pick<GemiClient, "scanCompanies"> & {
    listMetadata(list: GemiMetadataList): Promise<GemiMetadataEntry[]>;
  },
  filters: CompanyFilters,
  { offset, size }: { offset: number; size: number },
): Promise<CompanyPage> {
  let activities: string[] | undefined;
  if (filters.activities.length) {
    activities = (await gemi.listMetadata("activities"))
      .map(({ id }) => String(id))
      .filter((id) => filters.activities.some((code) => id.startsWith(code)));
    if (!activities.length) return { companies: [], total: 0, exact: true };
    // Then the other filters narrow it, and the main activity is checked here.
    if (activities.length > MAX_LIVE_CODES) activities = undefined;
  }
  // GEMI wants at least one filter, so any legal form is all of them.
  const anything =
    activities || filters.active !== null || filters.municipalities.length;
  const legalTypes =
    anything || filters.legalTypes.length
      ? filters.legalTypes
      : (await gemi.listMetadata("legalTypes")).map(({ id }) => Number(id));
  const { founded } = filters;
  const companies: CompanyPage["companies"] = [];
  let read = 0;
  let exact = false;
  for (let page = 0; page < MAX_LIVE_PAGES && !exact; page++) {
    const result = await gemi.scanCompanies({
      municipalities: filters.municipalities,
      legalTypes,
      isActive: filters.active ?? undefined,
      activities,
      sortBy: "-incorporationDate",
      offset: read,
    });
    read += result.count;
    for (const company of result.companies) {
      const date = company.incorporationDate?.slice(0, 10);
      if (founded && (!date || date < founded.from || date > founded.to)) {
        continue;
      }
      if (company.isBranch || company.arGemi % 1000) continue;
      const main = mainActivity(company)?.id;
      if (
        filters.activities.length &&
        !filters.activities.some((code) => main?.startsWith(code))
      ) {
        continue;
      }
      companies.push(company);
    }
    const oldest = result.companies.at(-1)?.incorporationDate?.slice(0, 10);
    exact =
      !result.count ||
      read >= result.total ||
      Boolean(founded && oldest && oldest < founded.from);
  }
  return {
    companies: companies.slice(offset, offset + size),
    total: companies.length,
    exact,
  };
}

/** Some descriptions of activities quote the tax code. */
function short(text: string): string {
  return text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT)}…` : text;
}

export function describeCompanies(listing: CompanyListing): string {
  const { companies, total, exact, page } = listing;
  const scope = listing.scope.join(", ");
  if (!total) {
    return exact
      ? `No companies in GEMI ${scope}.`
      : `None of the latest companies read from GEMI are ${scope}. There may be older ones: narrow the search by place, activity or legal form.`;
  }
  const pages = Math.ceil(total / PAGE_SIZE);
  return [
    `${exact ? "" : "More than "}${total} compan${total === 1 ? "y" : "ies"} in GEMI ${scope}. Branches are not counted.`,
    exact
      ? null
      : "Not all were counted: narrow the search for an exact number.",
    listing.placed && !listing.active
      ? "GEMI has no place for many closed companies, so those are missing."
      : null,
    companies.length
      ? // The copy goes by registration, which can come long after founding.
        `Roughly latest first${pages > 1 ? `, page ${page} of ${pages}` : ""}:`
      : `There is no page ${page}: the last is ${pages}.`,
    ...companies.map((company) => {
      const activity = mainActivity(company);
      return `- ${[
        company.coNameEl.replace(/\s+/g, " ").trim(),
        company.legalType?.descr,
        company.afm && `ΑΦΜ ${company.afm}`,
        `GEMI ${company.arGemi}`,
        company.municipality?.descr ?? company.prefecture?.descr,
        activity && `${activity.id} ${short(activity.descr ?? "")}`.trim(),
        company.incorporationDate &&
          `founded ${company.incorporationDate.slice(0, 10)}`,
        company.status?.descr,
      ]
        .filter(Boolean)
        .join(", ")}`;
    }),
    pages > page
      ? `${total - page * PAGE_SIZE} more: call again with page ${page + 1}.`
      : null,
  ]
    .filter(Boolean)
    .join("\n");
}
