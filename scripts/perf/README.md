# Screen request timings on a large profile

```bash
pnpm turbo run build --filter=@geniro/daemon
node scripts/perf/big-db.mjs <scratch userData> [--scale 1]   # ~1.5 GB, about a minute
node scripts/perf/measure.mjs <scratch userData> [name filter]
```

`big-db.mjs` writes a synthetic profile (750 team runs with 220 KB snapshots, 40 versions of a 200 KB team, 750 chats, 1.2M tool-call rows, 97k usage rows, 400k items, one thread with 2500 root rows and 40 calls). It creates the `runs` columns in the order git history added them, because SQLite walks a snapshot's overflow pages to reach any column after it. Never point either script at a real profile.

`first block ms` is the longest a `/health/check` ping waited while the request was out: how long the daemon answered nothing else.

## Before and after the GEN-794 read fixes (2026-12-14)

Both builds over one database, one after the other, warm page cache, Apple silicon under heavy other load (load average 30–55), so only the two columns compare. Each cell is the first request, then the second.

| request                    | before ms     | before block ms | after ms    | after block ms |
| -------------------------- | ------------- | --------------- | ----------- | -------------- |
| team page: team            | 60 / 12       | 43 / 6          | 30 / 10     | 37 / 4         |
| team page: header figures  | 2672 / 1987   | 2677 / 2001     | 124 / 144   | 112 / 133      |
| team page: full statistics | 13794 / 21730 | 6916 / 16548    | 4885 / 3241 | 486 / 103      |
| team page: versions        | 1669 / 2004   | 1649 / 1974     | 147 / 150   | 109 / 111      |
| team page: health          | 34 / 23       | 6 / 8           | 51 / 6      | 10 / 1         |
| chat list: chats           | 778 / 715     | 247 / 224       | 783 / 679   | 142 / 163      |
| chat list: team runs       | 1985 / 1730   | 1371 / 1024     | 1050 / 859  | 105 / 103      |
| thread open: first page    | 231 / 69      | 56 / 55         | 68 / 53     | 40 / 41        |
| thread open: state         | 29 / 10       | 11 / 6          | 10 / 4      | 1 / 1          |
| search: chats              | 161 / 121     | 165 / 145       | 61 / 53     | 2 / 2          |

Every other request on the list blocked for under 140 ms before and under 35 ms after. The absolute numbers are far below a 22 GB profile read from a cold cache, where the team statistics held the daemon for about 30 s. The synthetic thread has no shells, cards or delegates, so its `state` read is cheaper than a real one.
