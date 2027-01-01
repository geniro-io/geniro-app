---
description: App updates — reading the feed, staging, the swap, channels and failures
paths:
  - "apps/ui/src/main/update*"
  - "apps/ui/src/shared/update*"
---
# App updates

Updates are Geniro's own code (`updater.ts`, `update-installer.ts`, `update-service.ts`): electron-updater is not used.

- Nothing installs unasked: the check may be automatic, the download needs a press.
- Never replace the running bundle: stage beside the app and swap from `will-quit` as two renames.
- A release without `SHA256SUMS.txt` is refused.
- Every `rm` runs inside `withoutAsar`: under Electron `fs.rm` walks into an `app.asar` and never returns. `sweepUpdateDebris` matches only the names this code writes.
- Channels: every profile is on Stable until the user picks Beta.
