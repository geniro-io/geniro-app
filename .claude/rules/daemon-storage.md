---
description: Settings → Storage in the daemon — what it may delete, sweeps, compaction, orphans
paths:
  - "apps/daemon/src/v1/storage/**"
---
# Storage

- Every path the clean-up deletes is the data folder joined with a name it listed itself; no route takes a path.
- Archived chats go only through `ChatService.sweepArchivedBefore`, the one teardown path, with the cutoff the client was shown posted back; each run is re-read against it right before its purge. A request that names no cutoff is refused, never read as all of them, and `sweep-archived` never takes 0 days.
- A running daemon never compacts: the route writes a marker (refused while an agent works), and the next start runs `VACUUM` before listen, removing the marker first, so a crash is not repeated on every start.
- Orphans count soft-deleted rows as existing and must be older than `ORPHAN_MIN_AGE_MS`. A `settings.json.corrupt-*` copy is never a leftover: it is the only copy of what the file held.
