# Fixtures

- `kimdis-contracts.json` and `diavgeia-receiver.json` are recorded responses,
  trimmed to two items. Officials' emails and names, and a sole proprietor's
  name and tax ID, are replaced with placeholders.
- `gemi-company.json` is written by hand from the GEMI Swagger spec, because the
  API's published test key is rejected. Replace it with a recorded response once
  a registered key works. The person in it is a placeholder; the IDs inside
  `municipality`, `prefecture`, `legalType`, `gemiOffice` and `status` are
  invented.
