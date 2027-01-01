---
description: Seeders for local stands — what they may write, delete and stamp
paths:
  - "apps/daemon/src/db/seeders/**"
  - "apps/daemon/src/db/seed.ts"
---
# Seeding

Seeders live in `src/db/seeders/`, dev only: `SeedManager` is registered in the seed entry point, never in `mikro-orm.config.ts`.

- The seed refuses a real profile.
- Seeds are idempotent and delete only fixture rows: ids starting `seed-fixture-`, the few fixed UUID runs, and rows keyed by a fixture run, project or epic. Never `deleteAll`. Keep the `em.clear()` at the end of `clearFixtureRuns`.
- Runtime-owned tables get rows only for the seed's own runs, as the live writers would write them; a `usage_activity` row is deleted only by a scenario that wrote the history itself.
- A seeded board project is written only through `writeBoardProject`, into a folder of its own, so no worktree is cut from the checkout the stand runs from. The `readme` world is the exception (`/tmp/acme`).
- The seed stamps only the runs it wrote as the profile's own, never another run that was already unstamped (`seedAsOwnRuns`), and drops the previous daemon's stop note, or a boot would continue a fixture with a real CLI. A run that must read as working is stamped with another profile's id, which no boot touches (`stand-epics.ts`).
