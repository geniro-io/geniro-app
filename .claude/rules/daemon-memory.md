---
description: Shared memory — the memory store, handles, FTS, marks, triage, the cleanup check, import
paths:
  - "apps/daemon/src/v1/memory/**"
  - "apps/daemon/src/v1/mcp/tools/**/memory-*"
  - "apps/daemon/src/v1/agents/**/memory-*"
  - "apps/daemon/src/v1/agents/**/host-memory*"
  - "apps/daemon/src/v1/agents/adapters/**/*memory*"
  - "apps/daemon/src/db/memory-*"
  - "apps/ui/src/renderer/components/memory-row-text*"
  - "apps/daemon/src/v1/lessons/services/lesson-filing*"
---
# Shared memory

`v1/memory` — one memory every agent shares, whatever its CLI, through geniro's own tools. `MemoryModule` imports only `ProjectsModule`; agents, teams and MCP import it, never the reverse.

## Writing

- Every write goes through `MemoryService.save` / `forget` with a `MemoryActor`, serialized.
- Every list of titles, a new one too, cuts them through `shownTitle` (twin: the renderer's `shownMemoryTitle`); a read, an edit field and the export keep the whole one.
- Review mode (`agentWrites: pending`, user decision): an agent's NEW entry lands `pending`, and its update or forget of an existing one is refused, so reviewed text is never replaced unseen.
- Provenance is a plain copy, never a foreign key.
- Every memory route not guarded as desktop only is open to paired devices (user decision); a desktop-only one goes in a controller of its own, because `DesktopOnlyGuard` sits on the class.

## Reading

- Every tool result is masked with `redactSecrets`, and a whole body is quoted inside a fence with a random name, so a body cannot forge another entry's header.
- Memory tools are auto-approved everywhere, team members included (`isHostMemoryCall`), because a card per search would make memory unusable.

## What a run carries

- A new run snapshots the memory once, before its row exists, and every turn reads it off the row: it joins `sessionKey`, so anything read live would restart a kept CLI.
- An agent's unreviewed entry is not listed in the index and is reached only through `memory_search` (user decision: a note an agent was steered into saving must not speak in every later run). `indexable` and `reachExpression` are twins.
- Switching the memory off sends no `list_changed`.

## Teams and import

- Deleting a project settles its entries inside `ProjectsService.remove`'s transaction (`MemoryProjectRemovalService`), every statement on `tx` and no write queue. Only an explicit `forget` forgets them, else they move to Global (user decision). Entries left by projects deleted before this rule are never moved by themselves (user decision): no run reads them, and the user edits one where it stands or files it elsewhere.
- Import (`MemoryImportService`, desktop only) only READS each CLI's own memory, never through a symlink; it never writes, moves or deletes there. On its way to a CLI for the import's AI sort, every note's title, folder and text is masked with `redactSecrets` before any cut.

## Clean-up

- Keep (`keptAt`) is the user's only protection (user decision): a batch forget spares a kept row and names it. `warnedExpression` and the renderer's `warningOf` are twins.
- Whether an entry states a rule is what its writer said (`isRule`, stored as `statesRule`), never read off its words (user decision). One nobody said it of either way is warned like a rule, so the sweep never takes it.
- Forget and restore writes leave `updated_at` alone, so the user's list keeps its order.
- The check for duplicates and contradictions is one-shot questions on a press, never a chat analysis, and the user decides every pair (user decision). Leaving the page ends its queue as Stop does (user decision).
- The automatic sweep is off by default and forget-only (user decision). It waits for the usage backfill, else every entry would look unread.

## Marks (user decisions)

- `memory_feedback` and a reflection's effects are one vote per thread, every member of a team run together, only on an entry the run had in front of it. A mark is allowed while the user reviews agent writes, since it edits no entry.
- Enough net not-useful votes forget ANY active entry, unless `removeNotUseful` is off; an auto lesson nobody approved, promoted or marked helped in time expires; enough helped votes with no not-useful one promote it.
