# Screen request timings on a large profile

```bash
pnpm turbo run build --filter=@geniro/daemon
node scripts/perf/big-db.mjs <scratch userData> [--scale 1]   # ~1.5 GB, about a minute
node scripts/perf/measure.mjs <scratch userData> [name filter]
```

`big-db.mjs` writes a synthetic profile (750 team runs with 220 KB snapshots, 750 chats, 1.2M tool-call rows, 97k usage rows, 400k items, one thread with 2500 root rows and 40 calls). It creates the `runs` columns in the order git history added them, because SQLite walks a snapshot's overflow pages to reach any column after it. Never point either script at a real profile.

`first block ms` is the longest a `/health/check` ping waited while the request was out: how long the daemon answered nothing else.

## Before (2026-12-14, warm page cache, Apple silicon)

| request                    | first ms | first block ms | again ms | again block ms |
| -------------------------- | -------- | -------------- | -------- | -------------- |
| team page: header figures  | 2822     | 2832           | 1754     | 1739           |
| team page: full statistics | 5155     | 2707           | 4615     | 2907           |
| chat list: chats           | 547      | 164            | 512      | 149            |
| chat list: team runs       | 1123     | 687            | 1119     | 705            |
| thread open: first page    | 155      | 25             | 42       | 28             |
| thread open: state         | 9        | 3              | 4        | 1              |
| search: chats              | 31       | 19             | 31       | 19             |

Every other request on the list answered under 70 ms. The numbers are far below a 22 GB profile read from a cold cache, where the team statistics held the daemon for about 30 s. The synthetic thread has no shells, cards or delegates, so its `state` read is cheaper than a real one.
