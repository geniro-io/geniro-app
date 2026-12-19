### Improved

- **System analysis:** the count of threads in the period comes seven to ten times faster on a very large profile, in about 1.5 to 2.5 seconds where it took 11 to 13, and Start analysis is ready as soon as the count is, without waiting for the slower readings on the page
- **System analysis:** a refusal of a Geniro tool inside a script counts as one incident, apart from the script's own errors
- **Analyses:** long pages of an analysed thread say whether they are JSON, plain text or records, so a script joins and reads them without breaking

### Fixed

- **System analysis:** thread and team analyses run before an earlier fix are counted as uses again, instead of showing as never used
- **System analysis:** on a phone, Start analysis stays in place while the threads are counted, and the threads list opens full screen with a lost connection and its Retry above it
