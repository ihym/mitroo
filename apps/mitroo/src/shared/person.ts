// The companies that name a person, as find_person sends them to the widget.

import type { CompanyMatch } from "./search";

export interface PersonSearch {
  view: "person";
  query: string;
  /** Companies naming the person as director, manager or partner. */
  roles:
    | {
        status: "ok";
        /** Every company was read for the lookup on this day or later. */
        asOf: string;
        /** Companies that may name them, and how many GEMI was asked about. */
        possible: number;
        checked: number;
        /** The list is full: only a fuller name shows others. */
        full: boolean;
        matches: PersonMatch[];
      }
    /** The lookup needs a surname and a first name, both whole. */
    | { status: "short-name" }
    | { status: "no-key" }
    | { status: "error"; message: string };
  /** Sole traders, whose own name is the company's. */
  soleTraders:
    | { status: "ok"; matches: CompanyMatch[]; more: boolean }
    | { status: "no-key" }
    | { status: "error"; message: string };
  /**
   * The name with the closest surnames in GEMI, closest first, when nothing
   * was found and the surname looks misspelled.
   */
  suggestions: string[];
}

/** One name in one company; the same name elsewhere may be someone else. */
export interface PersonMatch {
  person: string;
  /** Only the father's name fits the one asked for: likely someone else. */
  byFather: boolean;
  roles: string[];
  since: string | null;
  until: string | null;
  current: boolean;
  share: string | null;
  company: {
    name: string;
    afm: string | null;
    legalType: string | null;
    status: string | null;
  };
}
