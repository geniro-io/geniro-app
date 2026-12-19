### Improved

- **System analysis:** the count of threads in the period comes several times faster — on a large test profile in under 3 seconds instead of about 9 — and Start analysis is ready as soon as the count is, without waiting for the slower readings on the page
- **System analysis:** a refusal of a Geniro tool inside a script counts as one incident, apart from the script's own errors
- **Analyses:** long pages of an analysed thread say whether they are JSON, plain text or records, so a script joins and reads them without breaking

### Fixed

- **System analysis:** thread and team analyses run before an earlier fix are counted as uses again, instead of showing as never used
- **System analysis:** Start analysis stays in place while the threads are counted, in a narrow window and on a phone, and on a phone the threads list opens full screen with a lost connection and its Retry above it
