---
"@potmlabs/mitroo": patch
---

`find_person` puts people whose father has the name asked for last, and no longer lets them crowd out the others. `related_companies` no longer takes a father and a son with each other's names for one person. A search without matches in GEMI says so instead of reporting an error, and a misnamed parameter is refused instead of ignored.
