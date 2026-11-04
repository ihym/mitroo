// Open calls for tender from KIMDIS notices: still accepting offers, closing
// soonest first.

import type { KimdisNotice } from "@mitroo/sources/kimdis";
import type { TenderItem, TenderSearch } from "../shared/tenders";
import type { Sources } from "./sources";

/** KIMDIS silently cuts longer deadline ranges; see the sources context. */
export const MAX_CLOSING_DAYS = 90;
/** Up to 200 notices read per search. */
const MAX_PAGES = 4;
const MAX_ITEMS = 100;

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
  const list = await sources.kimdis.listNotices(
    {
      title: filters.keywords,
      cpvItems: filters.cpv,
      // Whole days, so the same request repeats all day and the cache keeps
      // answering it; notices closed earlier today are dropped below.
      finalDateFrom: `${athensMinute(now).slice(0, 10)} 00:00`,
      finalDateTo: `${athensMinute(closingBy).slice(0, 10)} 23:59`,
      totalCostFrom: filters.minValue,
      totalCostTo: filters.maxValue,
    },
    { maxPages: MAX_PAGES },
  );
  const inRegion = regionMatcher(filters.region);
  const items = list.notices
    .filter((notice) => !notice.cancelled && !notice.revoked)
    .filter(inRegion)
    .flatMap((notice) => {
      const item = tenderItem(notice);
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
    items,
  };
}

function tenderItem(notice: KimdisNotice): TenderItem | null {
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
  };
}

/**
 * Matches a NUTS code prefix (EL43), a region name (Κρήτη) or part of a
 * prefecture or town name (Χανιά), ignoring case and accents.
 */
function regionMatcher(region?: string): (notice: KimdisNotice) => boolean {
  if (!region) return () => true;
  const query = fold(region);
  const prefix = /^EL\d*$/.test(query) ? query : REGIONS[query];
  return (notice) => {
    const code = notice.nutsCode?.key?.toUpperCase() ?? "";
    if (prefix) return code.startsWith(prefix);
    return [notice.nutsCode?.value, notice.nutsCity].some((name) =>
      name ? fold(name).includes(query) : false,
    );
  };
}

function fold(text: string): string {
  return text.normalize("NFD").replace(/\p{M}/gu, "").toUpperCase().trim();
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
  if (!search.items.length) {
    return `No open KIMDIS tenders ${scope} close by ${filters.closingBy.slice(0, 10)}.`;
  }
  const lines = [
    `${search.items.length} open KIMDIS tenders ${scope} close by ${filters.closingBy.slice(0, 10)}${
      search.complete
        ? ""
        : ` (KIMDIS matched ${search.total} notices and only the newest 200 were read; narrow the search for a complete list)`
    }, soonest first:`,
    ...search.items
      .slice(0, 15)
      .map(
        (item) =>
          `- closes ${athensDateTime(item.deadline)}: ${item.title} (${[
            item.authority,
            item.region,
            item.valueWithoutVat !== null &&
              `${euros(item.valueWithoutVat)} before VAT`,
            item.referenceNumber,
          ]
            .filter(Boolean)
            .join(", ")})`,
      ),
  ];
  if (search.items.length > 15) {
    lines.push(`…and ${search.items.length - 15} more in the widget.`);
  }
  lines.push("Source: KIMDIS open data. Times are Athens time.");
  return lines.join("\n");
}

const dateTime = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Europe/Athens",
});
const euroFormat = new Intl.NumberFormat("el-GR", {
  style: "currency",
  currency: "EUR",
});

function athensDateTime(iso: string): string {
  return dateTime.format(new Date(iso));
}

function euros(amount: number): string {
  return euroFormat.format(amount);
}
