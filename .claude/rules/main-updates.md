---
description: App updates — reading the feed, staging, the swap, channels and failures
paths:
  - "apps/ui/src/main/update*"
  - "apps/ui/src/shared/update*"
---
# App updates

`updater.ts` reads the feed, `update-installer.ts` stages and swaps, `update-service.ts` holds the policy and state. electron-updater is not used.

- Nothing installs unasked: the check may be automatic, the download needs a press.
- Never replace the running bundle: stage beside the app and swap from `will-quit` as two renames. The old bundle is moved aside, never deleted first; a failed second rename restores it. The swap records its outcome (`updates/last-attempt.json`), and the next launch shows a failed one.
- `ready` is an ending: a check never replaces it. Every phase still at work has a deadline that aborts it and disowns a late answer.
- A release without `SHA256SUMS.txt` is refused.
- Every `rm` runs inside `withoutAsar`: under Electron `fs.rm` walks into an `app.asar` and never returns. `sweepUpdateDebris` matches only the names this code writes.
- Channels: every profile is on Stable until the user picks Beta; pre-releases only on Beta, ordered by semver. An app running a beta takes a stable only when its `release.json` names a contained beta at or above its own version; otherwise it stays (`heldBeta`) and never installs an older version.
- When the API's anonymous limit is spent, the check reads `github.com` instead: on Stable the latest release's checksum file, on Beta the tag feed (`releases.atom`). That feed also lists tags whose release is a draft or was deleted, so a version counts only once its own `SHA256SUMS.txt` answers, and a feed that settles nothing keeps the refusal.
- Only a 404 says a release lacks a file. A `release.json` or `SHA256SUMS.txt` that fails any other way, or cannot be parsed, fails the check: never "up to date" over a newer release nobody could judge.
- An automatic check that fails is silent but for `lastFailure`; only a pressed check turns the phase to `error`. A failure is classified once (`shared/update-failure.ts`).
- `canInstall` is asked of the filesystem on each use; a translocated, read-only or other-account install gets the `brew upgrade` sentence.
