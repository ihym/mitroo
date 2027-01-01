// Open calls for tender from KIMDIS notices: still accepting offers, closing
// soonest first.

import type { KimdisNotice } from "@mitroo/sources/kimdis";
import type { TenderItem, TenderSearch } from "../shared/tenders";
import type { Sources } from "./sources";
import { euros, fold, stem } from "./text";
import { rarestStem, searchStems } from "./titles";

/** KIMDIS silently cuts longer deadline ranges. */
export const MAX_CLOSING_DAYS = 90;
/** Up to 500 notices read per search, as the region is looked for in them. */
const MAX_PAGES = 10;
const READ_LIMIT = MAX_PAGES * 50;
const MAX_ITEMS = 100;

/** Procedures where a body may take offers only from firms it invited. */
const RESTRICTED = /απευθείας ανάθεση|χωρίς προηγούμενη δημοσίευση/i;

/**
 * The full notice (διακήρυξη) over its short version (προκήρυξη), then the
 * newest filing.
 */
const NOTICE_RANK: Record<string, number> = { Διακήρυξη: 0, Πρόσκληση: 1 };

/**
 * Greece's NUTS 2 regions, so "Κρήτη" finds notices filed under Χανιά or
 * Ηράκλειο. KIMDIS tags notices with the finer NUTS 3 code (EL434 Χανιά).
 */
const REGIONS: Record<string, string> = {
  ΑΤΤΙΚΗ: "EL30",
  "ΒΟΡΕΙΟ ΑΙΓΑΙΟ": "EL41",
  "ΝΟΤΙΟ ΑΙΓΑΙΟ": "EL42",
  ΚΡΗΤΗ: "EL43",
  "ΑΝΑΤΟΛΙΚΗ ΜΑΚΕΔΟΝΙΑ ΚΑΙ ΘΡΑΚΗ": "EL51",
  "ΚΕΝΤΡΙΚΗ ΜΑΚΕΔΟΝΙΑ": "EL52",
  "ΔΥΤΙΚΗ ΜΑΚΕΔΟΝΙΑ": "EL53",
  ΗΠΕΙΡΟΣ: "EL54",
  ΘΕΣΣΑΛΙΑ: "EL61",
  "ΙΟΝΙΑ ΝΗΣΙΑ": "EL62",
  "ΔΥΤΙΚΗ ΕΛΛΑΔΑ": "EL63",
  "ΣΤΕΡΕΑ ΕΛΛΑΔΑ": "EL64",
  ΠΕΛΟΠΟΝΝΗΣΟΣ: "EL65",
};

export interface TenderFilters {
  keywords?: string;
  cpv?: string[];
  region?: string;
  closingWithinDays: number;
  minValue?: number;
  maxValue?: number;
}

export async function findOpenTenders(
  sources: Sources,
  filters: TenderFilters,
  now: Date,
): Promise<Omit<TenderSearch, "asOf">> {
  const closingBy = new Date(
    now.getTime() + filters.closingWithinDays * 86_400_000,
  );
  const stems = searchStems(filters.keywords);
  const read = (title: string | undefined, maxPages: number) =>
    sources.kimdis.listNotices(
      {
        title,
        cpvItems: filters.cpv,
        // Whole days, so the same request repeats all day and the cache keeps
        // answering it; notices closed earlier today are dropped below.
        finalDateFrom: `${athensMinute(now).slice(0, 10)} 00:00`,
        finalDateTo: `${athensMinute(closingBy).slice(0, 10)} 23:59`,
        totalCostFrom: filters.minValue,
        totalCostTo: filters.maxValue,
      },
      { maxPages },
    );
  const title = await rarestStem(
    stems,
    async (word) => (await read(word, 1)).total,
  );
  const list = await read(title, MAX_PAGES);
  const inRegion = regionMatcher(filters.region);
  const words = stems.length > 1 ? stems.map(fold) : [];
  const notices = list.notices
    .filter((notice) => !notice.cancelled && !notice.revoked)
    .filter(inRegion)
    .filter((notice) => {
      const title = fold(notice.title ?? "");
      return words.every((word) => title.includes(word));
    });
  const items = mergeRefiled(notices)
    .flatMap(({ notice, alsoFiledAs }) => {
      const item = tenderItem(notice, alsoFiledAs);
      return item && Date.parse(item.deadline) >= now.getTime() ? [item] : [];
    })
    .sort((a, b) => a.deadline.localeCompare(b.deadline))
    .slice(0, MAX_ITEMS);

  return {
    view: "tenders",
    filters: {
      keywords: filters.keywords ?? null,
      cpv: filters.cpv ?? [],
      region: filters.region ?? null,
      closingWithinDays: filters.closingWithinDays,
      closingBy: closingBy.toISOString(),
      minValue: filters.minValue ?? null,
      maxValue: filters.maxValue ?? null,
    },
    total: list.total,
    complete: list.complete,
    readLimit: READ_LIMIT,
    items,
  };
}

/**
 * Bodies often file one tender twice, its short notice (προκήρυξη) beside
 * the full one (διακήρυξη), or an invitation again with its title edited:
 * 24 of 200 cleaning notices (checked 19 November 2026). The same body,
 * deadline and value make one tender; without a value they stay apart,
 * since one body may close several calls the same day.
 */
export function mergeRefiled(
  notices: KimdisNotice[],
): { notice: KimdisNotice; alsoFiledAs: string[] }[] {
  const tenders = new Map<string, KimdisNotice[]>();
  for (const notice of notices) {
    const key = notice.totalCostWithoutVAT
      ? [
          notice.organization?.key,
          notice.finalSubmissionDate,
          notice.totalCostWithoutVAT,
        ].join("|")
      : notice.referenceNumber;
    tenders.set(key, [...(tenders.get(key) ?? []), notice]);
  }
  return [...tenders.values()].map((filings) => {
    const [notice, ...others] = filings.sort(
      (a, b) =>
        (NOTICE_RANK[a.noticeType?.value ?? ""] ?? 2) -
          (NOTICE_RANK[b.noticeType?.value ?? ""] ?? 2) ||
        (b.submissionDate ?? "").localeCompare(a.submissionDate ?? ""),
    );
    return {
      notice: notice!,
      alsoFiledAs: others.map((other) => other.referenceNumber),
    };
  });
}

function tenderItem(
  notice: KimdisNotice,
  alsoFiledAs: string[],
): TenderItem | null {
  if (!notice.finalSubmissionDate) return null;
  const cpv = new Map<string, string>();
  for (const detail of notice.objectDetails ?? []) {
    for (const code of detail.cpvs ?? []) cpv.set(code.key, code.value);
  }
  return {
    referenceNumber: notice.referenceNumber,
    title: notice.title?.trim() || notice.referenceNumber,
    authority: notice.organization?.value ?? null,
    deadline: athensToIso(notice.finalSubmissionDate),
    noticeType: notice.noticeType?.value ?? null,
    procedure: notice.typeOfProcedure?.value ?? null,
    contractType: notice.contractType?.value ?? null,
    valueWithoutVat: notice.totalCostWithoutVAT ?? null,
    region: notice.nutsCode?.value ?? null,
    city: notice.nutsCity ?? null,
    cpv: [...cpv].slice(0, 3).map(([code, label]) => ({ code, label })),
    restricted: RESTRICTED.test(notice.typeOfProcedure?.value ?? ""),
    alsoFiledAs,
  };
}

/** A place's words without their endings, so "Κρήτης" is also "Κρήτη". */
function placeStems(place: string): string[] {
  return place
    .split(/[\s,-]+/)
    .filter(Boolean)
    .map((word) => fold(stem(word)));
}

/**
 * Matches a NUTS code prefix (EL43), a region name (Κρήτη, Περιφέρεια
 * Κρήτης) or part of a prefecture or town name (Χανιά), ignoring case,
 * accents and endings.
 */
function regionMatcher(region?: string): (notice: KimdisNotice) => boolean {
  if (!region) return () => true;
  const code = region.trim().toUpperCase();
  const words = placeStems(region.replace(/^\s*περιφέρεια\s+/i, ""));
  // Not folded, which would make the code's Latin E a Greek one.
  const prefix = /^EL\d*$/.test(code)
    ? code
    : Object.entries(REGIONS).find(
        ([name]) => placeStems(name).join(" ") === words.join(" "),
      )?.[1];
  return (notice) => {
    const code = notice.nutsCode?.key?.toUpperCase() ?? "";
    if (prefix) return code.startsWith(prefix);
    return [notice.nutsCode?.value, notice.nutsCity].some((name) =>
      name ? words.every((word) => fold(name).includes(word)) : false,
    );
  };
}

/** "YYYY-MM-DD HH:mm" in Athens time, the only form KIMDIS accepts. */
function athensMinute(date: Date): string {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: "Europe/Athens",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(date)
      .map((part) => [part.type, part.value]),
  );
  return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}`;
}

/** KIMDIS deadlines are Athens wall-clock times without an offset. */
export function athensToIso(local: string): string {
  const asUtc = Date.parse(`${local.slice(0, 19)}Z`);
  const offset = new Intl.DateTimeFormat("en-US", {
    timeZone: "Europe/Athens",
    timeZoneName: "longOffset",
  })
    .formatToParts(new Date(asUtc))
    .find((part) => part.type === "timeZoneName")?.value;
  const [, sign, hours, minutes] =
    /GMT([+-])(\d{2}):(\d{2})/.exec(offset ?? "") ?? [];
  const shift = sign
    ? (sign === "+" ? 1 : -1) * (Number(hours) * 60 + Number(minutes)) * 60_000
    : 0;
  return new Date(asUtc - shift).toISOString();
}

export function describeTenders(search: TenderSearch): string {
  const { filters } = search;
  const scope = [
    filters.keywords && `"${filters.keywords}"`,
    filters.cpv.length && `CPV ${filters.cpv.join(", ")}`,
    filters.region && `in ${filters.region}`,
  ]
    .filter(Boolean)
    .join(" ");
  const partial = search.complete
    ? ""
    : ` (KIMDIS matched ${search.total} notices and only the newest ${search.readLimit} were read${
        filters.region
          ? ", before the region was applied, which KIMDIS cannot filter by"
          : ""
      }; for a complete list narrow it with CPV codes, a longer title stem or fewer days)`;
  if (!search.items.length) {
    return `No open KIMDIS tenders ${scope} close by ${filters.closingBy.slice(0, 10)}${partial}.`;
  }
  const lines = [
    `${search.items.length} open KIMDIS tenders ${scope} close by ${filters.closingBy.slice(0, 10)}${partial}, soonest first:`,
    ...search.items
      .slice(0, 15)
      .map(
        (item) =>
          `- closes ${athensDateTime(item.deadline)}: ${item.title} (${[
            item.authority,
            item.region,
            item.valueWithoutVat !== null &&
              `${euros(item.valueWithoutVat)} before VAT`,
            item.restricted &&
              `${item.procedure?.toLowerCase()}, so perhaps only for invited firms`,
            item.referenceNumber,
            item.alsoFiledAs.length &&
              `also filed as ${item.alsoFiledAs.join(", ")}`,
          ]
            .filter(Boolean)
            .join(", ")})`,
      ),
  ];
  if (search.items.length > 15) {
    lines.push(
      `…and ${search.items.length - 15} more, not listed here; a narrower search lists them all.`,
    );
  }
  lines.push("Source: KIMDIS open data. Times are Athens time.");
  return lines.join("\n");
}

const dateTime = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Europe/Athens",
});

function athensDateTime(iso: string): string {
  return dateTime.format(new Date(iso));
}
