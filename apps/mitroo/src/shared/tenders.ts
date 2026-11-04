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
}
