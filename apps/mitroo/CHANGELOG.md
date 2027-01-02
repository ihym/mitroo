# mitroo

## 0.8.1

### Patch Changes

- 0351c03: `find_company` finds a name whose words are typed in another order without a GEMI key too. The first search waits longer for the list of company names and, if it is still downloading, says to search again.

## 0.8.0

### Minor Changes

- 4fd685d: `find_company` finds a company by any word of its name, also without a GEMI key. mitroo downloads the names of GEMI's companies, without sole traders, when a search first needs them (about 30 MB).

### Patch Changes

- eeaabf9: `find_company` says when GEMI may have left out companies with a longer name than the one searched for, and how to find them.

## 0.7.0

### Minor Changes

- 9191d3f: `read_document` gives a page whose text cannot be read, such as a scan, as a picture for the model to read, and says so where it cannot draw it.

## 0.6.3

### Patch Changes

- 87a23f6: When GEMI has a tax ID on several records, the active one is shown, not a closed one that comes first, and companies of other names with the same tax ID are named. Tax IDs that no one company has are now told by their records and receivers' names, not by a list.

## 0.6.2

### Patch Changes

- e0f4563: Payments and contracts filed under a filler tax ID, such as 099999999, are no longer given to the one company registered with it, nor added up as one receiver. `find_company` and `company_overview` take a tax ID typed as the name, and a minimum amount above the maximum is refused instead of finding nothing.

## 0.6.1

### Patch Changes

- 70c3895: `find_person` puts people whose father has the name asked for last, and no longer lets them crowd out the others. `related_companies` no longer takes a father and a son with each other's names for one person. A search without matches in GEMI says so instead of reporting an error, and a misnamed parameter is refused instead of ignored.
- cf8d0e8: `open_tenders` finds the tenders of a region given as a NUTS code such as EL43, which never matched, and as "Περιφέρεια Κρήτης" or "Χανίων".

## 0.6.0

### Minor Changes

- 43b63fc: New `related_companies` tool: starting from one company, the others in GEMI with the same partners, managers or partner companies, with the share each holds. It answers which companies a group has. The Ownership tab opens it too.

## 0.5.0

### Minor Changes

- efbf8b4: - `public_body` reads every payment of all but the very largest bodies, up to 5,000 a quarter instead of 1,000, so the ranking of who it paid is right.
  - Searches of contracts and tenders find other endings of a Greek word, in any order: "καύσιμα" also finds "προμήθεια υγρών καυσίμων".
  - CPV codes work without their check digit.
  - When KIMDIS is busy, mitroo waits longer before giving up, and answers with what it has read after 40 seconds.
  - A public body's full name in Greeklish, such as "dimos athinaion", finds it without asking.
- 25adf62: - `public_body` says how many payments name no receiver or amount on Diavgeia, as most of ΕΟΠΥΥ's do, so its total is lower than what was paid.
  - `read_document` finds a word in another form: "Κύκλος εργασιών" also finds "κύκλου εργασιών".
  - `open_tenders` reads up to 500 calls instead of 200, and says so when it finds none in a region without having read them all.

### Patch Changes

- c2de8ec: - An amount on Diavgeia that is really the receiver's tax ID, typed into the wrong field, no longer counts as money paid.

## 0.4.1

### Patch Changes

- 7394d0c: mitroo is now `@potmlabs/mitroo` on npm, `io.github.potmlabs/mitroo` in the MCP Registry and potmlabs/mitroo on GitHub. `@ihym/mitroo` gets no more updates.

## 0.4.0

### Minor Changes

- bb98851: Three searches for questions that no single company answers: `search_contracts` lists and totals awards, contracts and tenders by public body, company, procedure, subject, amount and date, with the price of each item; `search_decisions` finds any decision on Diavgeia, also by the words inside it; `search_companies` counts and lists companies by place, activity, legal form, status and founding date.

## 0.3.2

### Patch Changes

- 7b0f304: A document can no longer end its own quote in what `read_document` returns, which could have passed its text off as mitroo's.
- 9ec4843: Names typed in Greeklish are found however you write them: "kataskevi", "hatzis", "bakalis" and "Stavros" now match Κατασκευή, Χατζής, Μπακάλης and Σταύρος.
- 511c0dc: Searching for "ΔΕΗ" or "ΕΥΔΑΠ" finds them: GEMI has them with full stops, "Δ.Ε.Η.", and mitroo left them out. Names spelled as you typed them now come before names that only sound alike, and active companies before closed ones.
- 45a5b2e: The instructions mitroo gives the assistant are shorter, without the personal data warnings.
- 29ee9e3: `read_document` opens every decision on Diavgeia: a municipality's shorter ΑΔΑ, such as ΨΕΥΙΩΗ5-ΓΚΖ, and those of 2010 and 2011 were refused. When Diavgeia has no PDF for a decision, it says so at once, not after 40 seconds.

  `public_body` finds a body however its abbreviation is written: "ΕΟΠΥΥ" and "eopyy" find "Ε.Ο.Π.Υ.Υ.". Names in Greeklish work too, such as "dimos chanion".

- 6f9efab: With your own copy of GEMI, the text of a document is saved after its first read, so opening it again is immediate.

## 0.3.1

### Patch Changes

- 99047ad: mitroo can answer from your own copy of the GEMI register, set with MITROO_GEMI_COPY; CONTRIBUTING.md says how to make one.
- 1437828: After GEMI misses a deadline, asking again soon no longer keeps later searches failing. A search for a person suggests other surnames only once every company has been checked.
- 1629699: The widget no longer shows scrollbars, or text cut at its edges, in Claude Code.

## 0.3.0

### Minor Changes

- 4a2a457: `find_person` copes with roughly typed names. The assistant is told to put Greeklish, nicknames, word endings and plain typos right before searching. When GEMI has nobody by that name, the answer gives the closest surnames it does have, and the assistant searches the first one and says so. The widget shows them as buttons.

### Patch Changes

- 0f08248: `read_document` reads GEMI filings again, financial statements included. GEMI now wants the key for these files too, and refused them without it.

## 0.2.1

### Patch Changes

- 336aec1: New versions are now published from GitHub, by the workflow in the repository, instead of from someone's computer.

## 0.2.0

### Minor Changes

- 6a030d3: New `company_ownership` tool and Ownership tab: a graph of who owns a company, from its current partners and shareholders in GEMI up through partner companies, three levels at most. Partner companies open their own overview. The People tab also shows partner companies by name, which GEMI's blank person name had left empty.
- 25fd842: New `find_person` tool: the companies whose GEMI record names a person, as director, manager, partner or sole trader, now or in the past. Names in the People and Ownership tabs open it too. GEMI cannot search by person, so mitroo downloads a file, updated every night, that says which companies to check, and then asks GEMI about each one. The file holds codes that several names share, never names. Namesakes are never taken for one person.
- 25fd842: The widget is in Greek, like the registers and the people who use it. A payment marked "Ανακλήθηκε" now says what that means: the public body withdrew the decision, so it is listed but not counted. On a phone, the people, person and open tenders tables fit without scrolling sideways. Messages about a register that failed are still in English.
- d6621b8: Company overviews say whether ΑΑΔΕ lists the company among legal entities with debts over 150.000 € to the State or to e-ΕΦΚΑ, overdue for more than a year, with the amounts and the date of the figures. The match is by tax ID only. Not being listed does not mean a company has no debts, and the answer says so. Individuals' debts, which ΑΑΔΕ lists apart, are not read.

### Patch Changes

- 7099585: Public contract totals count each contract once: amendments, which KIMDIS files as contracts restating the whole value, are listed but no longer added, and contracts signed with other contractors are counted apart from what the company signed alone. OTE's last 12 months fell from €4.15 billion to €141 million alone plus €80 million jointly.
- 9553269: Payments now load from Diavgeia for companies whose tax ID starts with 0, such as OTE and ΔΕΗ; Diavgeia used to refuse their query.
- 1f1ef49: The financial statements' button says "Download", since GEMI sends the files as downloads rather than pages to open.
- 172544c: When GEMI does not send a company's filings, the answer and the history tab say so. They used to say the company had none.
- 3cc17d7: `read_document` warns on pages whose text the PDF's fonts garble, such as a large group's statement tables, so the assistant trusts the numbers there and not the labels.
- 91735e1: Without a GEMI key, answers and the widget now say where to apply for a free one and where to set it, and the widget has a button that opens GEMI's application page. They used to point only to a `.env` file, which an installed mitroo does not read.
- a135002: Company search no longer fails when one of GEMI's records leaves a code's description empty, such as a prefecture without a name.
- 2de01c1: Lists a company's financial statements filed with GEMI, with their year, in the History tab and in the overview's text, and reads them with `read_document` by GEMI number and ΚΑΚ; "Read in chat" asks the assistant to read one.
- 84ff4fc: The package now includes the licences of the libraries inside the widget, and the README gives each register's terms of use.
- 95072fc: Updates zod to a version without a known memory-exhaustion vulnerability.
- 01dd361: Fixes from trying mitroo through a real client: public bodies match word by word, so "Ηρακλείου Κρήτης" finds Heraklion in Crete, and an exact name mentions its namesakes; company search shows the trading name a match was found by and drops unrelated near spellings; payers are named instead of shown as Diavgeia ids; a failed register tells the assistant to retry without refresh; code lists no longer make data look weeks old; and an unanswered picker no longer claims the person closed it.
- 6a50b4b: Works with a registered GEMI key: reads GEMI's real answers, keeps to its 8 requests a minute, ranks company searches by how closely the name matches, shows a board whose term is still running as current, and labels capital and shares.
- f9ad681: Contracts titled as amendments but not linked to the contract they change are marked "Amendment?" and their value given apart; `read_document` takes a `find` term and returns only the pages containing it; and `public_body` labels likely individuals among receivers, leaving out their tax IDs and not opening them as companies.
- f65bab4: Works while GEMI is overloaded: a company search falls back to KIMDIS after 25 seconds and an overview shows the other registers after 40, while GEMI's answer is still fetched and cached so asking again a minute later answers at once; slow documents keep downloading for the next call. Company names now match across Greek, Latin and Greeklish spellings, so "tria con" finds ΤΡΙΑ CON and "icon techniki" finds ICON TEXNIKH.
- bac6636: Open tenders show a tender filed twice (its short and full notice) once, mark direct awards as perhaps only for invited firms, say that title words and CPV codes narrow together, and explain that the region is applied after KIMDIS's 200-notice read limit.
- d459d93: From a second trial with a real client: overview and public body texts give the ΑΔΑΜ and ΑΔΑ that read_document and contract_chain take; the instructions point turnover questions at the filed financial statements; capped figures say they are a lower bound; after GEMI misses a deadline, calls for the next minute give it only 3 seconds; search results show each company's trading name; and text-only hosts are no longer told to look at the widget.
- 484d450: From a review of the widgets with real data: an overview no longer waits minutes for an overloaded GEMI (it shows the other registers after 40 seconds), a company's name falls back to the spelling the registers use most rather than the first one found, branches show as they load with those the search already found first, contracts list in filing order with amendments hidden until asked for, headline amounts are compact, the Registered card says when GEMI did not answer, and open tenders can hide direct awards.

## 0.1.0

### Minor Changes

- 2491b6d: First release: Greek company data from GEMI, KIMDIS and Diavgeia as an MCP server you run with `npx mitroo`, with widgets for MCP Apps hosts and a local response cache.
