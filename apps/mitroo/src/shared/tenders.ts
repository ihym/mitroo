// The open tenders open_tenders sends the widget as `structuredContent`.

export interface TenderSearch {
  view: "tenders";
  /** The filters as applied, for the widget's heading. */
  filters: {
    keywords: string | null;
    cpv: string[];
    region: string | null;
    closingWithinDays: number;
    /** The last day covered, as an ISO timestamp. */
    closingBy: string;
    minValue: number | null;
    maxValue: number | null;
  };
  /** Notices KIMDIS matched before the region filter and the read limit. */
  total: number;
  /** How many notices the read limit lets through, the newest first. */
  readLimit: number;
  complete: boolean;
  /** Still open, closing soonest first. */
  items: TenderItem[];
  /** When the oldest register answer used was fetched, as an ISO timestamp. */
  asOf: string;
}

export interface TenderItem {
  referenceNumber: string;
  title: string;
  authority: string | null;
  /** The deadline for offers, as an ISO timestamp. */
  deadline: string;
  noticeType: string | null;
  procedure: string | null;
  contractType: string | null;
  valueWithoutVat: number | null;
  region: string | null;
  city: string | null;
  cpv: { code: string; label: string }[];
  /**
   * A direct award or a negotiation without publication: the body may take
   * offers only from firms it invited.
   */
  restricted: boolean;
  /** The same tender filed again, such as its short notice beside the full one. */
  alsoFiledAs: string[];
}
