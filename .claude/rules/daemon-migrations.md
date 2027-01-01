---
description: The daemon's journaled migrations — order, transactions, files, library steps, failure
paths:
  - "apps/daemon/src/v1/migrations/**"
  - "apps/daemon/src/db/migrate-down*"
  - "apps/daemon/src/db/mikro-orm.config*"
  - "apps/daemon/src/main.ts"
  - "apps/ui/src/main/daemon-pidfile*"
---
# Migrations

- `main.ts` runs the journaled steps (`v1/migrations`) after the stranded-child reaper and BEFORE `orm.schema.update`, explicitly, never from a lifecycle hook, which fires after the sync.
- The registry (`utils/migration-registry.ts`) is append-only; an id (`NNNN-kebab-name`) is never reused or renamed once shipped.
- Every `database` step of a launch shares ONE transaction and is metadata-only DDL through the builder. Each does nothing when its source is missing: a new profile runs them before the sync has built anything. Never copy or rewrite the whole database, which is gigabytes.
- A `library` step moves files and rows together, right after the schema sync and before listen: its files land first, the rows and the journal in one transaction after.
- A `files` step runs after the commit, is idempotent, and backs up every file it rewrites first (`backup(path)`).
- A rename leaves indexes under their old names, and the sync would rebuild them outside the transaction: the step drops and recreates them under the derived names, or, on a table too large for the start deadline, the entity keeps the old name explicitly.
- `GENIRO_DAEMON_MIGRATING` is printed before each step (twin: the UI's `daemon-pidfile.ts`): it extends the supervisor's start deadline.
- `pnpm --filter @geniro/daemon migrate:down <id>` is dev only and refuses a profile a daemon runs on.
- Only a pass over every run's rows that cannot fit the start deadline runs off the ready path behind a versioned marker.
