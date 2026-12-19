### Improved

- **System analysis:** the count of threads in the period shows within a second, so Start analysis is ready almost at once instead of after minutes of "Counting…"
- **System analysis:** a refusal of a Geniro tool inside a script counts as one incident, apart from the script's own errors
- **Analyses:** long pages of an analysed thread say whether they are JSON, plain text or records, so a script joins and reads them without breaking

### Fixed

- **System analysis:** thread analyses run before an earlier fix are counted as uses again, instead of showing as never used
