---
"@potmlabs/mitroo": minor
---

- `public_body` reads every payment of all but the very largest bodies, up to 5,000 a quarter instead of 1,000, so the ranking of who it paid is right.
- Searches of contracts and tenders find other endings of a Greek word, in any order: "καύσιμα" also finds "προμήθεια υγρών καυσίμων".
- CPV codes work without their check digit.
- When KIMDIS is busy, mitroo waits longer before giving up, and answers with what it has read after 40 seconds.
- A public body's full name in Greeklish, such as "dimos athinaion", finds it without asking.
