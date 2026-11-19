// A stand-in for the GEMI OpenData API, answering in the shapes the real one
// sends, for tests and previews without a key. It knows one company,
// under Skroutz's tax ID so the real KIMDIS and Diavgeia data line up, and
// one branch. Every person in it is a placeholder.

import type { FetchLike } from "@mitroo/sources/http";

export const FAKE_GEMI_AFM = "800863970";
const COMPANY = 143321901000;
const BRANCH = 143321901001;

const company = {
  // GEMI sends its numbers as strings.
  arGemi: String(COMPANY),
  afm: FAKE_GEMI_AFM,
  coNameEl: "ΣΚΡΟΥΤΖ ΑΝΩΝΥΜΗ ΕΤΑΙΡΕΙΑ ΥΠΗΡΕΣΙΕΣ ΔΙΑΔΙΚΤΥΟΥ",
  coNamesEn: ["SKROUTZ SOCIETE ANONYME INTERNET SERVICES"],
  coTitlesEl: ["ΣΚΡΟΥΤΖ Α.Ε"],
  coTitlesEn: ["SKROUTZ SA"],
  municipality: { id: 1, descr: "ΝΕΑΣ ΙΩΝΙΑΣ" },
  prefecture: { id: 1, descr: "ΒΟΡΕΙΟΥ ΤΟΜΕΑ ΑΘΗΝΩΝ" },
  city: "ΝΕΑ ΙΩΝΙΑ",
  street: "ΑΛΕΚΟΥ ΠΑΝΑΓΟΥΛΗ",
  streetNumber: "91",
  zipCode: "14234",
  url: "https://www.skroutz.gr/",
  email: null,
  isBranch: false,
  objective: "Παροχή υπηρεσιών διαδικτύου.",
  legalType: { id: 1, descr: "ΑΕ" },
  gemiOffice: { id: 1, descr: "ΚΕΝΤΡΙΚΗ ΥΠΗΡΕΣΙΑ ΓΕΜΗ" },
  incorporationDate: "2017-08-02",
  lastStatusChange: "2017-08-02",
  status: { id: 3, descr: "Ενεργή" },
  activities: [
    {
      activity: { id: "63120000", descr: "Δραστηριότητες διαδικτυακών πυλών" },
      type: "Κύρια",
      dtFrom: "2017-08-02",
      dtTo: null,
    },
    {
      activity: {
        id: "73110000",
        descr: "Δραστηριότητες διαφημιστικών γραφείων",
      },
      type: "Δευτερεύουσα",
      dtFrom: "2019-03-01",
      dtTo: null,
    },
  ],
  persons: [
    {
      personName: "ΔΟΚΙΜΑΣΤΙΚΟ ΠΡΟΣΩΠΟ Α",
      role: "Πρόεδρος Δ.Σ.",
      category: "Διοικητικό συμβούλιο",
      dtFrom: "2024-06-30",
      // A board member's end date is the end of the term.
      dtTo: "2029-06-30",
      isRepresentativeAlone: true,
      percentage: "-",
    },
    {
      personName: "ΔΟΚΙΜΑΣΤΙΚΟ ΠΡΟΣΩΠΟ Β",
      role: "Διευθύνων Σύμβουλος",
      category: "Διοικητικό συμβούλιο",
      dtFrom: "2024-06-30",
      dtTo: "2029-06-30",
      isRepresentativeInCommon: true,
      percentage: "-",
    },
    {
      personName: "ΔΟΚΙΜΑΣΤΙΚΟ ΠΡΟΣΩΠΟ Γ",
      role: "Μέλος Δ.Σ.",
      dtFrom: "2017-08-02",
      dtTo: "2024-06-30",
    },
  ],
  capital: [
    {
      capitalStock: 62820,
      currency: "Euro",
      ecsokefalaiikes: 0,
      eggiitikes: 0,
    },
  ],
  stocks: [
    {
      stockTypeId: 1,
      amount: 62820,
      nominalPrice: 1,
      stockType: "Ονομαστικές, Κοινές",
    },
  ],
  branch: [BRANCH],
};

const branch = {
  ...company,
  arGemi: String(BRANCH),
  coNameEl: "ΣΚΡΟΥΤΖ Α.Ε. - ΥΠΟΚΑΤΑΣΤΗΜΑ ΘΕΣΣΑΛΟΝΙΚΗΣ",
  isBranch: true,
  municipality: { id: 2, descr: "ΘΕΣΣΑΛΟΝΙΚΗΣ" },
  city: "ΘΕΣΣΑΛΟΝΙΚΗ",
  street: "ΤΣΙΜΙΣΚΗ",
  streetNumber: "1",
  zipCode: "54624",
  branch: [],
};

const documents = {
  decision: [
    {
      dateAssemblyDecided: "2024-06-28",
      assembly: "Γενική Συνέλευση",
      decisionSubject: "Εκλογή Διοικητικού Συμβουλίου",
      summary: "Εκλογή νέου Διοικητικού Συμβουλίου με πενταετή θητεία.",
      kak: "4212345",
      dateAnnounced: "2024-06-29",
      dateRegistrated: "2024-06-30",
      applicationStatusDescription: "Ολοκληρωμένη",
      assemblyDecisionUrl: "https://publicity.businessportal.gr/",
    },
    {
      dateAssemblyDecided: "2025-06-20",
      assembly: "Γενική Συνέλευση",
      decisionSubject: "Έγκριση οικονομικών καταστάσεων",
      decisionSubjectID: "79",
      summary: "Έγκριση των οικονομικών καταστάσεων της χρήσης 2024.",
      kak: "5212345",
      // Real filings point at the API's downloadFile; this one leads nowhere.
      assemblyDecisionUrl: "https://example.com/statements.pdf",
      dateRegistrated: "2025-07-02",
      applicationStatusDescription: "Ολοκληρωμένη",
    },
  ],
  publication: [{ url: "https://publicity.businessportal.gr/", kad: "1001" }],
};

/** Answers GEMI requests the way GEMI does; anything else is a 404. */
export const fakeGemi: FetchLike = async (url, init) => {
  const headers = new Headers(init?.headers);
  if (!headers.get("api_key"))
    return new Response("Unauthorized", { status: 401 });
  const { pathname, searchParams } = new URL(url);
  const path = pathname.replace(/^.*\/opendata\/v1/, "");

  if (path === "/companies") {
    const name = searchParams.get("name")?.toUpperCase();
    const matches =
      searchParams.get("afm") === FAKE_GEMI_AFM ||
      (name !== undefined && company.coNameEl.includes(name));
    const results = matches ? [company] : [];
    return Response.json({
      searchMetadata: {
        totalCount: results.length,
        resultsOffset: 0,
        resultsSize: String(results.length),
      },
      searchResults: results,
    });
  }
  if (path === `/companies/${COMPANY}/documents`)
    return Response.json(documents);
  if (path === `/companies/${COMPANY}`) return Response.json(company);
  if (path === `/companies/${BRANCH}`) return Response.json(branch);
  if (path.startsWith("/metadata/")) return Response.json([]);
  return new Response("Not found", { status: 404 });
};
