---
description: Seeders for local stands — what they may write, delete and stamp
paths:
  - "apps/daemon/src/db/seeders/**"
  - "apps/daemon/src/db/seed.ts"
---
# Seeding

Scenarios and the command: `scripts/stand/README.md`. Seeders live in `src/db/seeders/`, dev only: excluded from the build, and `SeedManager` is registered in the seed entry point, never in `mikro-orm.config.ts`.

- It refuses a real profile; `GENIRO_SEED_FORCE=1` overrides.
- Seeds are idempotent and delete only fixture rows: ids starting `seed-fixture-`, the few fixed UUID runs, and rows keyed by a fixture run, project or epic. Never `deleteAll`. Keep the `em.clear()` at the end of `clearFixtureRuns`.
- Runtime-owned tables get rows only for the seed's own runs, as the live writers would write them; a `usage_activity` row is never deleted, except by `readme`, `team-results` and `team-analysis-runs`, which replace the history they wrote themselves.
- A seeded board project is written only through `writeBoardProject`, into a folder of its own, so no worktree is cut from the checkout the stand runs from. The `readme` world is the exception (`/tmp/acme`).
- It stamps only the runs it wrote as the profile's own, never another run that was already unstamped (`seedAsOwnRuns`), and drops the previous daemon's stop note, or a boot would continue a fixture with a real CLI. A run that must read as working is stamped with another profile's id, which no boot touches (`stand-epics.ts`).
