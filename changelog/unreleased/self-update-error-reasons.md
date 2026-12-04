### Improved

- **Updates:** when an update fails, Settings → General says at which step and why, and what to do about it, with Retry, Download manually, Copy details and Open update log
- **Updates:** every update step is written to its own log, `logs/update.log` in Geniro's data folder, with how long each step took and why one failed
- **Updates:** Geniro checks there is enough disk space before it downloads an update

### Fixed

- Updates no longer fail on a slow connection after 15 minutes of downloading, and a download that stops continues where it left off on the next try
- An update that could not be put in place when Geniro quit is now reported on the next launch instead of being offered again with no explanation
