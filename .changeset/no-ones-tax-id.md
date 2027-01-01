---
"@potmlabs/mitroo": patch
---

Payments and contracts filed under a filler tax ID, such as 099999999, are no longer given to the one company registered with it, nor added up as one receiver. `find_company` and `company_overview` take a tax ID typed as the name, and a minimum amount above the maximum is refused instead of finding nothing.
