// Made-up results for the stories, their stand-in host and their render
// test. Every company, body and person here is invented: the tax IDs (ΑΦΜ)
// fail the official checksum, so none can belong to anyone, and people are
// placeholders. Dates count from today, so deadlines stay in the future.

import type { CallToolResult } from "@modelcontextprotocol/client";
import type { BodyOverview, BodyReceiver } from "@/shared/body";
import type { CompanyComparison, ComparedCompany } from "@/shared/compare";
import type {
  Branch,
  CompanyOverview,
  ContractItem,
  DebtsSection,
  Filing,
  OverviewPeriod,
  PaymentItem,
  RegisterCompany,
  StatementsFiling,
} from "@/shared/overview";
import type { CompanyGroup, GroupFound } from "@/shared/group";
import type { OwnedCompany, OwnershipGraph } from "@/shared/ownership";
import type { PersonSearch } from "@/shared/person";
import type { CompanySearch } from "@/shared/search";
import type { TenderItem, TenderSearch } from "@/shared/tenders";

const DAY = 86_400_000;
const now = Date.now();
const timestamp = (days: number) => new Date(now + days * DAY).toISOString();
const date = (days: number) => timestamp(days).slice(0, 10);

const asOf = timestamp(-0.02);
export const lastTwelveMonths: OverviewPeriod = {
  from: date(-365),
  to: date(0),
  year: null,
};

function inYear(year: number | null): OverviewPeriod {
  return year === null
    ? lastTwelveMonths
    : { from: `${year}-01-01`, to: `${year}-12-31`, year };
}

/** Picks the n-th entry of a list, round and round. */
const pick = <T>(list: T[], n: number): T => list[n % list.length]!;

/** A tax ID whose check digit is wrong, so it can belong to no one. */
function fakeAfm(n: number): string {
  const digits = `0999${String(n).padStart(4, "0")}`;
  const sum = [...digits].reduce(
    (total, digit, index) => total + Number(digit) * 2 ** (8 - index),
    0,
  );
  return `${digits}${(((sum % 11) % 10) + 1) % 10}`;
}

// Companies.

export const AFM = {
  alfa: fakeAfm(1),
  beta: fakeAfm(2),
  gamma: fakeAfm(3),
  delta: fakeAfm(4),
  holding: fakeAfm(5),
  zeta: fakeAfm(6),
  epsilonOne: fakeAfm(7),
  epsilonTwo: fakeAfm(8),
};

const AUTHORITIES = [
  "ΔΗΜΟΣ ΔΟΚΙΜΗΣ",
  "ΠΕΡΙΦΕΡΕΙΑ ΔΟΚΙΜΑΣΤΙΚΗΣ ΜΑΚΕΔΟΝΙΑΣ",
  "ΓΕΝΙΚΟ ΝΟΣΟΚΟΜΕΙΟ ΔΟΚΙΜΗΣ",
  "ΥΠΟΥΡΓΕΙΟ ΔΟΚΙΜΑΣΤΙΚΩΝ ΥΠΟΘΕΣΕΩΝ",
];
const WORKS = [
  "Συντήρηση οδικού δικτύου",
  "Ανακατασκευή σχολικού κτιρίου και ενεργειακή αναβάθμιση",
  "Προμήθεια υλικών ύδρευσης",
  "Αποκατάσταση ζημιών από θεομηνία",
  "Μελέτη αντιπλημμυρικής προστασίας",
];

/** Every fifth an amendment of an older contract, every sixth joint. */
function contracts(count: number, cancelledAt = -1): ContractItem[] {
  return Array.from({ length: count }, (_, n) => {
    const amendment = n % 5 === 4;
    // Every seventh says it changes a contract, though nothing links them.
    const titledAmendment = !amendment && n % 7 === 6;
    return {
      referenceNumber: `26SYMV${String(990_000_000 + n).padStart(9, "0")}`,
      title: `${amendment ? "1η τροποποίηση: " : titledAmendment ? "Παράταση: " : ""}${pick(WORKS, n)} (${n + 1})`,
      // An amendment repeats its contract's older signing date.
      signedDate: date(-12 - n * 23 - (amendment ? 400 : 0)),
      filedDate: date(-12 - n * 23),
      authority: pick(AUTHORITIES, n),
      procedure: pick(["Ανοικτή διαδικασία", "Απευθείας ανάθεση"], n),
      amountWithoutVat: n === 3 ? null : 18_500 + ((n * 37_123) % 410_000),
      cancelled: n === cancelledAt,
      amendment,
      titledAmendment,
      joint: n % 6 === 2,
    };
  });
}

const TYPES = {
  paid: { typeId: "Β.2.2", typeLabel: "ΟΡΙΣΤΙΚΟΠΟΙΗΣΗ ΠΛΗΡΩΜΗΣ" },
  committed: { typeId: "Β.1.3", typeLabel: "ΑΝΑΛΗΨΗ ΥΠΟΧΡΕΩΣΗΣ" },
  awarded: {
    typeId: "Δ.1",
    typeLabel: "ΑΝΑΘΕΣΗ ΕΡΓΩΝ / ΠΡΟΜΗΘΕΙΩΝ / ΥΠΗΡΕΣΙΩΝ / ΜΕΛΕΤΩΝ",
  },
};

function payments(count: number, revokedAt = -1): PaymentItem[] {
  return Array.from({ length: count }, (_, n) => {
    const type = pick(
      [TYPES.paid, TYPES.paid, TYPES.committed, TYPES.awarded],
      n,
    );
    return {
      ada: `ΨΔΚ${n}46ΜΤΛΒ-${pick(["ΑΒΓ", "ΔΕΖ", "ΗΘΙ"], n)}`,
      subject: `${type.typeLabel === TYPES.paid.typeLabel ? "Πληρωμή" : "Δαπάνη"} για ${pick(WORKS, n).toLowerCase()}`,
      issueDate: timestamp(-6 - n * 17),
      ...type,
      payer: pick(AUTHORITIES, n + 1),
      revoked: n === revokedAt,
      amount: n === 5 ? null : 4_200 + ((n * 9_871) % 96_000),
    };
  });
}

function contractValue(items: ContractItem[], joint: boolean): number {
  return items
    .filter(
      (item) => !item.cancelled && !item.amendment && item.joint === joint,
    )
    .reduce((sum, item) => sum + (item.amountWithoutVat ?? 0), 0);
}

function moneyFor(contractItems: ContractItem[], paymentItems: PaymentItem[]) {
  const counted = paymentItems.filter((item) => !item.revoked);
  const byType = Object.values(TYPES).flatMap(({ typeId, typeLabel }) => {
    const items = counted.filter((item) => item.typeId === typeId);
    return items.length
      ? [
          {
            typeId,
            label: typeLabel,
            count: items.length,
            amount: items.reduce((sum, item) => sum + (item.amount ?? 0), 0),
          },
        ]
      : [];
  });
  const payers = new Map<string, { count: number; amount: number }>();
  for (const item of counted.filter((item) => item.typeId === "Β.2.2")) {
    const payer = payers.get(item.payer!) ?? { count: 0, amount: 0 };
    payer.count += 1;
    payer.amount += item.amount ?? 0;
    payers.set(item.payer!, payer);
  }
  return {
    contracts: {
      status: "ok" as const,
      total: contractItems.length,
      complete: true,
      contracts: contractItems.filter((item) => !item.amendment).length,
      amendments: contractItems.filter((item) => item.amendment).length,
      valueWithoutVat: contractValue(contractItems, false),
      jointValueWithoutVat: contractValue(contractItems, true),
      titledAmendments: {
        count: contractItems.filter((item) => item.titledAmendment).length,
        valueWithoutVat: contractItems
          .filter((item) => item.titledAmendment && !item.cancelled)
          .reduce((sum, item) => sum + (item.amountWithoutVat ?? 0), 0),
      },
      items: contractItems,
    },
    payments: {
      status: "ok" as const,
      total: paymentItems.length,
      complete: true,
      paid: byType.find((type) => type.typeId === "Β.2.2")?.amount ?? 0,
      revoked: paymentItems.filter((item) => item.revoked).length,
      byType,
      topPayers: [...payers]
        .map(([name, payer]) => ({ afm: null, name, ...payer }))
        .sort((a, b) => b.amount - a.amount),
      items: paymentItems,
    },
  };
}

function filings(count: number): Filing[] {
  const subjects = [
    "Έγκριση οικονομικών καταστάσεων",
    "Εκλογή Διοικητικού Συμβουλίου",
    "Αύξηση μετοχικού κεφαλαίου",
    "Μεταφορά έδρας",
  ];
  return Array.from({ length: count }, (_, n) => ({
    date: n === count - 1 ? null : date(-40 - n * 120),
    subject: n === count - 1 ? "Καταστατικό σύστασης" : pick(subjects, n),
    summary: n === count - 1 ? null : `${pick(subjects, n)} της εταιρείας.`,
    decidedBy: n === count - 1 ? null : "Γενική Συνέλευση",
    kak: String(4_990_000 + n),
    status: "Ολοκληρωμένη",
    url: "https://example.com/",
  }));
}

/** A year's statements filed each autumn, the latest year first. */
function statements(count: number): StatementsFiling[] {
  const lastYear = new Date().getFullYear() - 1;
  return Array.from({ length: count }, (_, n) => ({
    year: lastYear - n,
    date: date(-60 - n * 365),
    kak: String(4_980_000 + n),
    url: "https://example.com/",
  }));
}

const alfaRegister: RegisterCompany = {
  arGemi: 990000001000,
  name: "ΑΛΦΑ ΤΕΧΝΙΚΗ ΑΝΩΝΥΜΗ ΕΤΑΙΡΕΙΑ ΚΑΤΑΣΚΕΥΩΝ",
  otherNames: ["ALFA TECHNIKI CONSTRUCTION S.A.", "ΑΛΦΑ ΤΕΧΝΙΚΗ Α.Ε."],
  legalType: "ΑΕ",
  status: "Ενεργή",
  statusSince: "2012-03-14",
  incorporationDate: "2012-03-14",
  gemiOffice: "ΕΠΙΜΕΛΗΤΗΡΙΟ ΔΟΚΙΜΗΣ",
  address: "ΟΔΟΣ ΔΟΚΙΜΗΣ 12, 54600 ΔΟΚΙΜΗ",
  municipality: "ΔΟΚΙΜΗΣ",
  prefecture: "ΔΟΚΙΜΑΣΤΙΚΗΣ",
  website: "https://example.com/",
  email: "info@example.com",
  objective:
    "Η εκτέλεση δημόσιων και ιδιωτικών τεχνικών έργων, η εκπόνηση μελετών και η εμπορία δομικών υλικών.",
  activities: [
    {
      code: "42110000",
      description: "Κατασκευή δρόμων και αυτοκινητοδρόμων",
      type: "Κύρια",
    },
    {
      code: "71121000",
      description: "Δραστηριότητες μηχανικών και συναφείς τεχνικές συμβουλές",
      type: "Δευτερεύουσα",
    },
  ],
  people: [
    {
      name: "ΔΟΚΙΜΑΣΤΙΚΟ ΠΡΟΣΩΠΟ Α",
      kind: "person",
      partner: false,
      role: "Πρόεδρος Δ.Σ. και Διευθύνων Σύμβουλος",
      since: "2022-06-30",
      until: null,
      current: true,
      representation: "alone",
      share: null,
    },
    {
      name: "ΔΟΚΙΜΑΣΤΙΚΟ ΠΡΟΣΩΠΟ Β",
      kind: "person",
      partner: false,
      role: "Αντιπρόεδρος Δ.Σ.",
      since: "2022-06-30",
      until: null,
      current: true,
      representation: "jointly",
      share: null,
    },
    {
      name: "ΔΟΚΙΜΑΣΤΙΚΗ ΣΥΜΜΕΤΟΧΩΝ Α.Ε.",
      kind: "company",
      partner: true,
      role: "Μέτοχος",
      since: "2012-03-14",
      until: null,
      current: true,
      representation: null,
      share: "60%",
    },
    {
      name: "ΕΨΙΛΟΝ ΣΥΜΜΕΤΟΧΕΣ Ι.Κ.Ε.",
      kind: "company",
      partner: true,
      role: "Μέτοχος",
      since: "2019-01-10",
      until: null,
      current: true,
      representation: null,
      share: "25%",
    },
    {
      name: "ΔΟΚΙΜΑΣΤΙΚΟ ΠΡΟΣΩΠΟ Δ",
      kind: "person",
      partner: true,
      role: "Μέτοχος",
      since: "2012-03-14",
      until: null,
      current: true,
      representation: null,
      share: "15%",
    },
    {
      name: "ΔΟΚΙΜΑΣΤΙΚΟ ΠΡΟΣΩΠΟ Γ",
      kind: "person",
      partner: false,
      role: "Μέλος Δ.Σ.",
      since: "2012-03-14",
      until: "2022-06-30",
      current: false,
      representation: null,
      share: null,
    },
  ],
  capital: [
    { label: "Κεφάλαιο", value: "1.250.000,00 €" },
    { label: "Μετοχές (Ονομαστικές, Κοινές)", value: "125.000 των 10,00 €" },
  ],
  branches: [990000001001, 990000001002, 990000001003],
  // The search that found the company also brought its first branch.
  branchDetails: [
    {
      arGemi: 990000001001,
      name: "ΑΛΦΑ ΤΕΧΝΙΚΗ Α.Ε. - ΥΠΟΚΑΤΑΣΤΗΜΑ ΔΟΚΙΜΟΠΟΛΗΣ",
      address: "ΛΕΩΦΟΡΟΣ ΔΟΚΙΜΗΣ 3, 41222 ΔΟΚΙΜΟΠΟΛΗ",
      municipality: "ΔΟΚΙΜΟΠΟΛΗΣ",
      status: "Ενεργή",
    },
  ],
  filings: filings(13),
  statements: statements(4),
  filingsError: null,
  sameAfm: [],
};

export const BRANCHES: Branch[] = [
  {
    arGemi: 990000001001,
    name: "ΑΛΦΑ ΤΕΧΝΙΚΗ Α.Ε. - ΥΠΟΚΑΤΑΣΤΗΜΑ ΔΟΚΙΜΟΠΟΛΗΣ",
    address: "ΛΕΩΦΟΡΟΣ ΔΟΚΙΜΗΣ 3, 41222 ΔΟΚΙΜΟΠΟΛΗ",
    municipality: "ΔΟΚΙΜΟΠΟΛΗΣ",
    status: "Ενεργή",
  },
  {
    arGemi: 990000001002,
    name: "ΑΛΦΑ ΤΕΧΝΙΚΗ Α.Ε. - ΕΡΓΟΤΑΞΙΟ",
    address: null,
    municipality: "ΔΟΚΙΜΗΣ",
    status: "Ενεργή",
  },
  {
    arGemi: 990000001003,
    name: "ΑΛΦΑ ΤΕΧΝΙΚΗ Α.Ε. - ΑΠΟΘΗΚΗ",
    address: "ΒΙΠΕ ΔΟΚΙΜΗΣ, 57022",
    municipality: "ΔΟΚΙΜΗΣ",
    status: "Διαγραμμένη",
  },
];

const debtsList = {
  asOf: "2025-06-24",
  url: "https://www.aade.gr/exypiretisi-enimerosi/dimosiopoiisi-ofeileton-parabaton",
};
const notListed: DebtsSection = { status: "not-listed", ...debtsList };

/** A registered company with contracts, payments, people and branches. */
export const alfa: CompanyOverview = {
  view: "company",
  afm: AFM.alfa,
  asOf,
  name: alfaRegister.name,
  period: lastTwelveMonths,
  register: { status: "found", company: alfaRegister },
  ...moneyFor(contracts(14, 6), payments(18, 2)),
  debts: notListed,
};

/** The same company, on ΑΑΔΕ's list for debts to both creditors. */
export const alfaIndebted: CompanyOverview = {
  ...alfa,
  debts: {
    status: "listed",
    ...debtsList,
    name: "ΑΛΦΑ ΤΕΧΝΙΚΗ ΑΝΩΝΥΜΗ ΕΤΑΙΡΕΙΑ",
    state: {
      tax: 1_234_567.89,
      customs: null,
      surcharges: 456_789.01,
      total: 1_691_356.9,
    },
    efka: { base: 210_400.55, surcharges: 98_765.43, total: 309_165.98 },
  },
};

/** The same company while no GEMI key is configured, as today. */
export const alfaWithoutKey: CompanyOverview = {
  ...alfa,
  name: "ΑΛΦΑ ΤΕΧΝΙΚΗ Α.Ε.",
  register: { status: "no-key" },
};

const betaRegister: RegisterCompany = {
  ...alfaRegister,
  arGemi: 990000002000,
  name: "ΒΗΤΑ ΥΠΗΡΕΣΙΕΣ ΚΑΘΑΡΙΣΜΟΥ ΜΟΝΟΠΡΟΣΩΠΗ Ι.Κ.Ε.",
  otherNames: [],
  legalType: "ΙΚΕ",
  statusSince: "2019-09-02",
  incorporationDate: "2019-09-02",
  website: null,
  email: null,
  objective: "Υπηρεσίες καθαρισμού κτιρίων.",
  activities: [
    {
      code: "81210000",
      description: "Γενικός καθαρισμός κτιρίων",
      type: "Κύρια",
    },
  ],
  people: [alfaRegister.people[1]!],
  capital: [{ label: "Κεφάλαιο", value: "5.000,00 €" }],
  branches: [],
  branchDetails: [],
  filings: filings(2),
  statements: [],
  filingsError: null,
  sameAfm: [],
};

export const beta: CompanyOverview = {
  view: "company",
  afm: AFM.beta,
  asOf,
  name: betaRegister.name,
  period: lastTwelveMonths,
  register: { status: "found", company: betaRegister },
  ...moneyFor(contracts(3), payments(4)),
  debts: notListed,
};

/** A company struck off the register, with nothing in the period. */
export const gamma: CompanyOverview = {
  view: "company",
  afm: AFM.gamma,
  asOf,
  name: "ΓΑΜΜΑ ΕΜΠΟΡΙΚΗ Ο.Ε.",
  period: lastTwelveMonths,
  register: {
    status: "found",
    company: {
      ...betaRegister,
      arGemi: 990000003000,
      name: "ΓΑΜΜΑ ΕΜΠΟΡΙΚΗ Ο.Ε.",
      legalType: "ΟΕ",
      status: "Διαγραμμένη",
      statusSince: "2024-12-31",
      incorporationDate: "2008-05-20",
      activities: [],
      people: [],
      capital: [],
      filings: [],
      statements: [],
      filingsError: null,
      sameAfm: [],
    },
  },
  ...moneyFor([], []),
  debts: notListed,
};

/** A tax ID no register knows. */
export const unknown: CompanyOverview = {
  view: "company",
  afm: AFM.delta,
  asOf,
  name: null,
  period: lastTwelveMonths,
  register: { status: "not-found" },
  ...moneyFor([], []),
  debts: notListed,
};

/** Every register failing at once. */
export const failing: CompanyOverview = {
  ...alfa,
  register: { status: "error", message: "GEMI answered HTTP 503." },
  contracts: {
    status: "error",
    message: "KIMDIS did not answer within 30 seconds.",
  },
  payments: { status: "error", message: "Diavgeia answered HTTP 500." },
  debts: { status: "error", message: "ΑΑΔΕ answered HTTP 503" },
};

// Ownership.

const zetaOwned: OwnedCompany = {
  name: "ΖΗΤΑ ΧΟΛΝΤΙΝΓΚ ΕΤΑΙΡΕΙΑ ΠΕΡΙΟΡΙΣΜΕΝΗΣ ΕΥΘΥΝΗΣ",
  afm: AFM.zeta,
  arGemi: 990000006000,
  legalType: "ΕΠΕ",
  status: "Ενεργή",
  owners: [
    {
      name: "ΔΟΚΙΜΑΣΤΙΚΟ ΠΡΟΣΩΠΟ Ε",
      roles: ["Εταίρος - Μέλος", "Διαχειριστής"],
      share: "50%",
      since: "2015-02-01",
      holder: { kind: "person" },
    },
    {
      name: "ΔΟΚΙΜΑΣΤΙΚΟ ΠΡΟΣΩΠΟ ΣΤ",
      roles: ["Εταίρος - Μέλος"],
      share: "50%",
      since: "2015-02-01",
      holder: { kind: "person" },
    },
  ],
};

const holdingOwned: OwnedCompany = {
  name: "ΔΟΚΙΜΑΣΤΙΚΗ ΣΥΜΜΕΤΟΧΩΝ ΑΝΩΝΥΜΗ ΕΤΑΙΡΕΙΑ",
  afm: AFM.holding,
  arGemi: 990000005000,
  legalType: "ΑΕ",
  status: "Ενεργή",
  owners: [
    {
      name: "ΖΗΤΑ ΧΟΛΝΤΙΝΓΚ Ε Π Ε",
      roles: ["Μέτοχος"],
      share: "70%",
      since: "2011-06-01",
      holder: { kind: "company", found: zetaOwned },
    },
    {
      name: "ΔΟΚΙΜΑΣΤΙΚΗ ΕΠΕΝΔΥΤΙΚΗ LTD",
      roles: ["Μέτοχος"],
      share: "30%",
      since: "2011-06-01",
      holder: { kind: "company", unresolved: { reason: "not-in-gemi" } },
    },
  ],
};

/** A shareholder company with two levels above it, a name GEMI has twice, and a person. */
export const alfaOwnership: OwnershipGraph = {
  view: "ownership",
  afm: AFM.alfa,
  asOf,
  result: {
    status: "found",
    root: {
      name: alfaRegister.name,
      afm: AFM.alfa,
      arGemi: alfaRegister.arGemi,
      legalType: "ΑΕ",
      status: "Ενεργή",
      owners: [
        {
          name: "ΔΟΚΙΜΑΣΤΙΚΗ ΣΥΜΜΕΤΟΧΩΝ Α.Ε.",
          roles: ["Μέτοχος"],
          share: "60%",
          since: "2012-03-14",
          holder: { kind: "company", found: holdingOwned },
        },
        {
          name: "ΕΨΙΛΟΝ ΣΥΜΜΕΤΟΧΕΣ Ι.Κ.Ε.",
          roles: ["Μέτοχος"],
          share: "25%",
          since: "2019-01-10",
          holder: {
            kind: "company",
            unresolved: {
              reason: "several",
              candidates: [
                {
                  name: "ΕΨΙΛΟΝ ΣΥΜΜΕΤΟΧΕΣ Ι.Κ.Ε.",
                  afm: AFM.epsilonOne,
                  detail: "Ενεργή, ΔΟΚΙΜΗΣ",
                },
                {
                  name: "ΕΨΙΛΟΝ ΣΥΜΜΕΤΟΧΕΣ Ι.Κ.Ε.",
                  afm: AFM.epsilonTwo,
                  detail: "Διαγραμμένη, ΔΟΚΙΜΟΠΟΛΗΣ",
                },
              ],
            },
          },
        },
        {
          name: "ΔΟΚΙΜΑΣΤΙΚΟ ΠΡΟΣΩΠΟ Δ",
          roles: ["Μέτοχος"],
          share: "15%",
          since: "2012-03-14",
          holder: { kind: "person" },
        },
      ],
    },
  },
};

/** A company whose partners GEMI does not list, as for most ΑΕ. */
export const noOwners: OwnershipGraph = {
  view: "ownership",
  afm: AFM.beta,
  asOf,
  result: {
    status: "found",
    root: {
      name: "ΒΗΤΑ ΑΝΩΝΥΜΗ ΕΤΑΙΡΕΙΑ",
      afm: AFM.beta,
      arGemi: 990000002000,
      legalType: "ΑΕ",
      status: "Ενεργή",
      owners: [],
    },
  },
};

export const ownershipFailing: OwnershipGraph = {
  view: "ownership",
  afm: AFM.alfa,
  asOf,
  result: {
    status: "error",
    message: "GEMI did not answer within 40 seconds",
  },
};

export const ownershipWithoutKey: OwnershipGraph = {
  view: "ownership",
  afm: AFM.alfa,
  asOf,
  result: { status: "no-key" },
};

const OWNERSHIP: Record<string, OwnershipGraph> = {
  [AFM.alfa]: alfaOwnership,
  [AFM.beta]: noOwners,
};

/** The shareholder above alfa, to open from its ownership graph. */
const holding: CompanyOverview = {
  ...beta,
  afm: AFM.holding,
  name: holdingOwned.name,
  register: {
    status: "found",
    company: {
      ...betaRegister,
      arGemi: holdingOwned.arGemi,
      name: holdingOwned.name,
      legalType: "ΑΕ",
      people: [],
    },
  },
};

const COMPANIES: Record<string, CompanyOverview> = {
  [AFM.alfa]: alfa,
  [AFM.holding]: holding,
  [AFM.beta]: beta,
  [AFM.gamma]: gamma,
  [AFM.delta]: unknown,
};

// Searches.

export const searchInGemi: CompanySearch = {
  view: "search",
  query: "δοκιμ",
  source: "gemi",
  gemiError: null,
  longNamesMissing: true,
  namesDownloading: false,
  soleTradersMissing: false,
  matches: [
    { name: alfa.name!, afm: AFM.alfa, detail: "Ενεργή, ΔΟΚΙΜΗΣ" },
    { name: beta.name!, afm: AFM.beta, detail: "Ενεργή, ΔΟΚΙΜΗΣ" },
    { name: gamma.name!, afm: AFM.gamma, detail: "Διαγραμμένη, ΔΟΚΙΜΗΣ" },
  ],
  more: false,
};

export const searchInKimdis: CompanySearch = {
  ...searchInGemi,
  source: "kimdis",
  longNamesMissing: false,
  namesDownloading: false,
  matches: searchInGemi.matches
    .slice(0, 2)
    .map((match) => ({ ...match, detail: null })),
};

/** GEMI too slow, so the search fell back to KIMDIS. */
export const searchWhenGemiIsSlow: CompanySearch = {
  ...searchInKimdis,
  gemiError: "GEMI did not answer within 25 seconds",
};

export const searchWithoutMatches: CompanySearch = {
  ...searchInGemi,
  query: "ωμέγα",
  matches: [],
};

// A person's name in companies.

const personRoles: Extract<PersonSearch["roles"], { status: "ok" }> = {
  status: "ok",
  asOf: timestamp(-12),
  possible: 2,
  checked: 2,
  full: false,
  matches: [
    {
      person: "ΔΟΚΙΜΑΣΤΙΚΟΣ ΕΤΑΙΡΟΣ",
      byFather: false,
      roles: ["Διαχειριστής", "Εταίρος"],
      since: "2019-09-02",
      until: null,
      current: true,
      share: "60%",
      company: {
        name: beta.name!,
        afm: AFM.beta,
        legalType: "ΙΚΕ",
        status: "Ενεργή",
      },
    },
    {
      person: "ΔΟΚΙΜΑΣΤΙΚΟΣ ΔΟΚΙΜΟΣ ΕΤΑΙΡΟΣ",
      byFather: true,
      roles: ["Μέλος Δ.Σ."],
      since: "2012-03-01",
      until: "2018-06-30",
      current: false,
      share: null,
      company: {
        name: gamma.name!,
        afm: AFM.gamma,
        legalType: "ΑΕ",
        status: "Διαγραμμένη",
      },
    },
  ],
};

export const personFound: PersonSearch = {
  view: "person",
  query: "ΔΟΚΙΜΑΣΤΙΚΟΣ ΕΤΑΙΡΟΣ",
  roles: personRoles,
  soleTraders: {
    status: "ok",
    matches: [
      {
        name: "ΔΟΚΙΜΑΣΤΙΚΟΣ ΕΤΑΙΡΟΣ",
        afm: AFM.alfa,
        detail: "Ενεργή, ΔΟΚΙΜΗΣ",
      },
    ],
    more: false,
  },
  suggestions: [],
};

/** More companies may name them than GEMI answered about in one search. */
export const personInPart: PersonSearch = {
  ...personFound,
  roles: { ...personRoles, possible: 23, checked: 8 },
};

/** A surname alone, while GEMI is too slow for the sole traders as well. */
export const personShortName: PersonSearch = {
  ...personFound,
  query: "ΔΟΚΙΜΑΣΤΙΚΟΣ",
  roles: { status: "short-name" },
  soleTraders: {
    status: "error",
    message: "GEMI did not answer within 25 seconds",
  },
};

export const personNotFound: PersonSearch = {
  ...personFound,
  query: "ΔΟΚΙΜΑΣΤΙΚΗ ΑΓΝΩΣΤΗ",
  roles: { ...personRoles, possible: 1, checked: 1, matches: [] },
  soleTraders: { status: "ok", matches: [], more: false },
};

/** Nothing found, and the surname is close to two that GEMI has. */
export const personMisspelled: PersonSearch = {
  ...personNotFound,
  query: "ΔΟΚΙΜΑΣΤΚΟΣ ΕΤΑΙΡΟΣ",
  suggestions: ["ΔΟΚΙΜΑΣΤΙΚΟΣ ΕΤΑΙΡΟΣ", "ΔΟΚΙΜΑΣΤΑΚΟΣ ΕΤΑΙΡΟΣ"],
};

// Companies with the same people.

const alfaGroupFound: GroupFound = {
  status: "found",
  company: {
    name: alfaRegister.name,
    title: null,
    afm: AFM.alfa,
    legalType: "ΑΕ",
    status: "Ενεργή",
    municipality: "ΔΟΚΙΜΗΣ",
    activity: "Υπηρεσίες εστιατορίου",
  },
  people: ["ΔΟΚΙΜΑΣΤΙΚΟΣ ΕΤΑΙΡΟΣ", "ΔΟΚΙΜΑΣΤΙΚΟ ΠΡΟΣΩΠΟ Δ"],
  peopleLeft: 0,
  peopleAsOf: timestamp(-12),
  possible: 2,
  checked: 2,
  full: false,
  related: [
    {
      name: beta.name!,
      title: "ΤΑΒΕΡΝΑ ΔΟΚΙΜΗ",
      afm: AFM.beta,
      legalType: "ΙΚΕ",
      status: "Ενεργή",
      municipality: "ΔΟΚΙΜΗΣ",
      activity: "Υπηρεσίες παροχής γευμάτων με πλήρη εξυπηρέτηση εστιατορίου",
      shared: [
        { name: "ΔΟΚΙΜΑΣΤΙΚΟΣ ΕΤΑΙΡΟΣ", kind: "person", share: "60%" },
        { name: "ΔΟΚΙΜΑΣΤΙΚΟ ΠΡΟΣΩΠΟ Δ", kind: "person", share: "20%" },
        { name: "ΔΟΚΙΜΑΣΤΙΚΗ HOLDING B.V.", kind: "company", share: "20%" },
      ],
      ownership: null,
      close: true,
    },
    {
      name: gamma.name!,
      title: null,
      afm: AFM.gamma,
      legalType: "ΑΕ",
      status: "Διαγραμμένη",
      municipality: "ΔΟΚΙΜΟΠΟΛΗΣ",
      activity: null,
      shared: [{ name: "ΔΟΚΙΜΑΣΤΙΚΟΣ ΕΤΑΙΡΟΣ", kind: "person", share: null }],
      ownership: null,
      close: false,
    },
  ],
};

export const alfaGroup: CompanyGroup = {
  view: "group",
  afm: AFM.alfa,
  asOf,
  result: alfaGroupFound,
};

export const groupInPart: CompanyGroup = {
  ...alfaGroup,
  result: { ...alfaGroupFound, possible: 41, checked: 7 },
};

export const groupWithoutPeople: CompanyGroup = {
  ...alfaGroup,
  result: { status: "no-people", company: alfaGroupFound.company },
};

export const groupFailing: CompanyGroup = {
  ...alfaGroup,
  result: {
    status: "error",
    message: "GEMI did not answer within 40 seconds",
  },
};

// Comparisons.

function compared(overview: CompanyOverview): ComparedCompany {
  const company =
    overview.register.status === "found" ? overview.register.company : null;
  const { contracts, payments } = overview;
  const authorities = new Map<string, number>();
  if (contracts.status === "ok") {
    for (const item of contracts.items.filter((item) => !item.cancelled)) {
      authorities.set(
        item.authority!,
        (authorities.get(item.authority!) ?? 0) + (item.amountWithoutVat ?? 0),
      );
    }
  }
  const [topAuthority] = [...authorities].sort((a, b) => b[1] - a[1]);
  return {
    afm: overview.afm,
    name: overview.name,
    errors: [],
    register: company && {
      legalType: company.legalType,
      status: company.status,
      incorporationDate: company.incorporationDate,
    },
    contracts:
      contracts.status === "ok"
        ? {
            count: contracts.items.length,
            valueWithoutVat: contracts.valueWithoutVat,
            topAuthority: topAuthority
              ? { name: topAuthority[0], value: topAuthority[1] }
              : null,
            complete: contracts.complete,
          }
        : null,
    payments:
      payments.status === "ok"
        ? {
            paid: payments.paid,
            count:
              payments.byType.find((type) => type.typeId === "Β.2.2")?.count ??
              0,
            decisions: payments.total,
            revoked: payments.revoked,
            topPayer: payments.topPayers[0] ?? null,
            complete: payments.complete,
          }
        : null,
  };
}

export const twoCompanies: CompanyComparison = {
  view: "compare",
  period: lastTwelveMonths,
  asOf,
  companies: [compared(alfa), compared(beta)],
};

const COMPARED: Record<string, ComparedCompany> = {
  [AFM.alfa]: compared(alfa),
  [AFM.beta]: compared(beta),
  [AFM.gamma]: compared(gamma),
  [AFM.delta]: {
    ...compared(unknown),
    name: "ΔΕΛΤΑ ΣΥΜΒΟΥΛΕΥΤΙΚΗ ΑΝΩΝΥΜΗ ΕΤΑΙΡΕΙΑ ΠΑΡΟΧΗΣ ΥΠΗΡΕΣΙΩΝ ΠΛΗΡΟΦΟΡΙΚΗΣ ΚΑΙ ΕΠΙΚΟΙΝΩΝΙΩΝ",
    errors: ["KIMDIS answered HTTP 503", "Diavgeia answered HTTP 500"],
    contracts: null,
    payments: null,
  },
};

/** Four companies, one struck off and one whose registers failed. */
export const fourCompanies: CompanyComparison = {
  ...twoCompanies,
  companies: Object.values(COMPARED),
};

// Public bodies.

const RECEIVERS = [
  alfa.name!,
  beta.name!,
  "ΕΨΙΛΟΝ ΕΝΕΡΓΕΙΑΚΗ Α.Ε.",
  "ΖΗΤΑ ΤΡΟΦΙΜΑ Ε.Π.Ε.",
  "ΗΤΑ ΠΛΗΡΟΦΟΡΙΚΗ Α.Ε.",
  "ΔΟΚΙΜΑΣΤΙΚΟ ΠΡΟΣΩΠΟ Δ",
  "ΘΗΤΑ ΜΕΤΑΦΟΡΙΚΗ Ι.Κ.Ε.",
];

function receivers(count: number): BodyReceiver[] {
  return Array.from({ length: count }, (_, n) => ({
    // Receivers 0 and 1 are the companies above; the person has no ΑΦΜ.
    afm: [AFM.alfa, AFM.beta][n] ?? (n === 5 ? null : fakeAfm(100 + n)),
    name:
      n < RECEIVERS.length ? RECEIVERS[n]! : `ΔΟΚΙΜΑΣΤΙΚΟΣ ΠΡΟΜΗΘΕΥΤΗΣ ${n}`,
    amount: Math.round(640_000 / (n + 1)),
    count: Math.max(1, 24 - n * 2),
    largestAda: `ΨΕΚ${n}46ΜΤΛΒ-ΔΟΚ`,
    person: n === 5,
  }));
}

const ranked = receivers(14);
const sum = (key: "amount" | "count") =>
  ranked.reduce((total, receiver) => total + receiver[key], 0);

/** A body whose payments were only partly read, past the read limit. */
export const body: BodyOverview = {
  view: "body",
  body: {
    uid: "99001",
    name: "ΔΗΜΟΣ ΔΟΚΙΜΗΣ",
    afm: fakeAfm(900),
    category: "ΔΗΜΟΣ",
    supervisor: "ΥΠΟΥΡΓΕΙΟ ΕΣΩΤΕΡΙΚΩΝ",
  },
  period: lastTwelveMonths,
  asOf,
  payments: {
    status: "ok",
    total: sum("count") + 56,
    read: sum("count"),
    complete: false,
    paid: sum("amount"),
    withoutAmount: 38,
    receivers: ranked.length,
    top: ranked,
  },
};

export const bodyWithoutPayments: BodyOverview = {
  ...body,
  payments: {
    status: "ok",
    total: 0,
    read: 0,
    complete: true,
    paid: 0,
    withoutAmount: 0,
    receivers: 0,
    top: [],
  },
};

export const bodyFailing: BodyOverview = {
  ...body,
  payments: { status: "error", message: "Diavgeia answered HTTP 500." },
};

// Open tenders.

const TENDERS: Omit<TenderItem, "referenceNumber" | "deadline">[] = [
  {
    title: "Υπηρεσίες καθαρισμού σχολικών μονάδων για δύο έτη",
    authority: "ΔΗΜΟΣ ΔΟΚΙΜΗΣ",
    noticeType: "Προκήρυξη",
    procedure: "Ανοικτή διαδικασία",
    contractType: "Υπηρεσίες",
    valueWithoutVat: 412_000,
    region: "Αττική",
    city: "ΔΟΚΙΜΗ",
    cpv: [{ code: "90919200-4", label: "Υπηρεσίες καθαρισμού γραφείων" }],
    restricted: false,
    // Its short notice, filed beside the full one.
    alsoFiledAs: ["26PROC990000100"],
  },
  {
    title: "Προμήθεια ειδών καθαριότητας",
    authority: "ΓΕΝΙΚΟ ΝΟΣΟΚΟΜΕΙΟ ΔΟΚΙΜΗΣ",
    noticeType: "Διακήρυξη",
    procedure: "Συνοπτικός διαγωνισμός",
    contractType: "Προμήθειες",
    valueWithoutVat: null,
    region: "Αττική",
    city: null,
    cpv: [
      { code: "39830000-9", label: "Προϊόντα καθαρισμού" },
      { code: "33760000-5", label: "Χαρτί υγείας και χαρτομάντιλα" },
    ],
    restricted: false,
    alsoFiledAs: [],
  },
  {
    title: "Καθαρισμός και απολύμανση δημοτικών κτιρίων",
    authority: "ΠΕΡΙΦΕΡΕΙΑ ΔΟΚΙΜΑΣΤΙΚΗΣ ΑΤΤΙΚΗΣ",
    noticeType: "Προκήρυξη",
    procedure: "Ανοικτή διαδικασία",
    contractType: "Υπηρεσίες",
    valueWithoutVat: 96_500,
    region: "Αττική",
    city: "ΔΟΚΙΜΟΠΟΛΗ",
    cpv: [{ code: "90911200-8", label: "Υπηρεσίες καθαρισμού κτιρίων" }],
    restricted: false,
    alsoFiledAs: [],
  },
  {
    title: "Καθαρισμός οικοπέδων και κοινόχρηστων χώρων",
    authority: "ΔΗΜΟΣ ΔΟΚΙΜΗΣ",
    noticeType: "Πρόσκληση",
    procedure: "Απευθείας ανάθεση",
    contractType: "Υπηρεσίες",
    valueWithoutVat: 24_800,
    region: "Αττική",
    city: "ΔΟΚΙΜΗ",
    cpv: [{ code: "77314000-4", label: "Υπηρεσίες συντήρησης οικοπέδων" }],
    restricted: true,
    alsoFiledAs: [],
  },
];

/** Hours until each tender closes, soonest first. */
const CLOSING_IN_HOURS = [5, 20, 30, 50, 75, 110, 160, 230, 300, 400, 520, 700];

export const tenders: TenderSearch = {
  view: "tenders",
  filters: {
    keywords: "καθαρισμ",
    cpv: [],
    region: "Αττική",
    closingWithinDays: 30,
    closingBy: timestamp(30),
    minValue: 20_000,
    maxValue: null,
  },
  total: 38,
  complete: true,
  readLimit: 200,
  items: CLOSING_IN_HOURS.map((hours, n) => ({
    ...pick(TENDERS, n),
    referenceNumber: `26PROC${String(990_000_000 + n).padStart(9, "0")}`,
    deadline: timestamp(hours / 24),
  })),
  asOf,
};

export const noTenders: TenderSearch = { ...tenders, total: 0, items: [] };

// The stand-in host's answers.

function result(structuredContent: object, text: string): CallToolResult {
  return {
    content: [{ type: "text", text }],
    structuredContent: { ...structuredContent },
  };
}

function failure(text: string): CallToolResult {
  return { content: [{ type: "text", text }], isError: true };
}

/** What mitroo would answer a tool call, from the fixtures above. */
export function answer(
  name: string,
  args: Record<string, unknown>,
): CallToolResult {
  const period = inYear(typeof args.year === "number" ? args.year : null);
  switch (name) {
    case "company_overview": {
      const overview = COMPANIES[String(args.afm)];
      return overview
        ? result(
            { ...overview, period },
            `Overview of ${overview.name ?? overview.afm}.`,
          )
        : failure(`No register knows ΑΦΜ ${String(args.afm)}.`);
    }
    case "company_ownership": {
      const graph = OWNERSHIP[String(args.afm)];
      return graph
        ? result(graph, "Ownership.")
        : result(
            {
              view: "ownership",
              afm: String(args.afm),
              asOf,
              result: { status: "not-found" },
            },
            "Not in GEMI.",
          );
    }
    case "related_companies":
      return result(
        { ...alfaGroup, afm: String(args.afm) },
        "Related companies.",
      );
    case "find_person":
      return result(
        { ...personFound, query: String(args.name) },
        "Companies naming a person.",
      );
    case "company_branches": {
      const wanted = new Set(args.arGemi as number[]);
      return result(
        { branches: BRANCHES.filter((branch) => wanted.has(branch.arGemi)) },
        "Branches.",
      );
    }
    case "compare_companies": {
      const companies = (args.afms as string[]).flatMap(
        (afm) => COMPARED[afm] ?? [],
      );
      return result({ ...twoCompanies, period, companies }, "Comparison.");
    }
    case "public_body":
      return result({ ...body, period }, `Payments by ${body.body.name}.`);
    case "open_tenders":
      return result(tenders, "Open tenders.");
    default:
      return failure(`The stand-in host does not know ${name}.`);
  }
}
