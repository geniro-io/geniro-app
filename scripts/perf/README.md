# Screen request timings on a large profile

```bash
pnpm turbo run build --filter=@geniro/daemon
node scripts/perf/big-db.mjs <scratch userData> [--scale 1]   # ~1.5 GB, about a minute
node scripts/perf/measure.mjs <scratch userData> [name filter]
```

`big-db.mjs` writes a synthetic profile (750 team runs with 220 KB snapshots, 750 chats, 1.2M tool-call rows, 97k usage rows, 400k items, one thread with 2500 root rows and 40 calls). It creates the `runs` columns in the order git history added them, because SQLite walks a snapshot's overflow pages to reach any column after it. Never point either script at a real profile.

`first block ms` is the longest a `/health/check` ping waited while the request was out: how long the daemon answered nothing else.

## Before and after the GEN-794 read fixes (2026-12-14)

Both builds over one database, one after the other, warm page cache, Apple silicon under heavy other load (load average 40–55), so only the two columns compare. The second request of each pair.

| request                    | before ms | before block ms | after ms | after block ms |
| -------------------------- | --------- | --------------- | -------- | -------------- |
| team page: header figures  | 1878      | 1862            | 391      | 122            |
| team page: full statistics | 6851      | 4114            | 5916     | 150            |
| chat list: chats           | 2045      | 538             | 1408     | 142            |
| chat list: team runs       | 2268      | 1572            | 1949     | 169            |
| thread open: first page    | 71        | 58              | 122      | 109            |
| thread open: state         | 6         | 2               | 5        | 1              |
| search: chats              | 48        | 35              | 62       | 2              |

On the first request after a start the full statistics blocked 5536 ms before and 269 ms after. Every other request on the list answered under 130 ms in both. The absolute numbers are far below a 22 GB profile read from a cold cache, where the team statistics held the daemon for about 30 s. The synthetic thread has no shells, cards or delegates, so its `state` read is cheaper than a real one.
