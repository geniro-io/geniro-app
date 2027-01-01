---
description: The daemon's journaled migrations — order, transactions, files, library steps, failure
paths:
  - "apps/daemon/src/v1/migrations/**"
  - "apps/daemon/src/db/migrate-down*"
  - "apps/daemon/src/db/mikro-orm.config*"
  - "apps/daemon/src/main.ts"
---
# Migrations

`v1/migrations`: one journaled runner for what the additive schema sync cannot express.

- `main.ts` runs it after the stranded-child reaper and BEFORE `orm.schema.update`, explicitly, never from a lifecycle hook, which fires after the sync.
- The registry (`utils/migration-registry.ts`) is append-only; an id (`NNNN-kebab-name`) is never reused or renamed once shipped.
- Every `database` step of a launch shares ONE transaction and is metadata-only DDL through the builder. Each does nothing when its source is missing: a new profile runs them before the sync has built anything. Never copy or rewrite the whole database, which is gigabytes.
- A `library` step moves files and rows together, right after the schema sync and before listen. Its files land first, the rows and the journal in one transaction after; one cut off between them puts the files back on the next launch and starts over. What 0009 left behind for good: `agents-library.md` → _Migration 0009_.
- A `files` step runs after the commit, is idempotent, and backs up every file it rewrites first (`backup(path)`).
- A rename leaves indexes under their old names, and the sync would rebuild them outside the transaction: the step drops and recreates them under the derived names, or, on a table too large for the start deadline, the entity keeps the old name explicitly.
- Before each step the daemon prints `GENIRO_DAEMON_MIGRATING` (twin: the UI's `daemon-pidfile.ts`), which extends the supervisor's start deadline. A failure writes `migration-error.json` and exits `MIGRATION_FAILED_EXIT_CODE`; the supervisor shows it and does not respawn.
- `pnpm --filter @geniro/daemon migrate:down <id>` is dev only and refuses a profile a daemon runs on.
- A new one-shot step goes in the registry. Only a pass over every run's rows that cannot fit the start deadline runs off the ready path behind a versioned marker.
