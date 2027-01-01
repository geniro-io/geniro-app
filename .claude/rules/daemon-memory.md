---
description: Shared memory — the memory store, handles, FTS, marks, triage, the cleanup check, import
paths:
  - "apps/daemon/src/v1/memory/**"
  - "apps/daemon/src/v1/mcp/tools/**/memory-*"
  - "apps/daemon/src/v1/agents/**/memory-*"
  - "apps/daemon/src/v1/agents/**/host-memory*"
  - "apps/daemon/src/v1/agents/adapters/**/*memory*"
  - "apps/daemon/src/db/memory-*"
---
# Shared memory

`v1/memory` — one memory every agent shares, whatever its CLI, through geniro's own tools (base `MemoryMcpTool`, `mcp-tools.md`). `MemoryModule` imports only `ProjectsModule`; agents, teams and MCP import it, never the reverse.

## Writing

- Every write goes through `MemoryService.save` / `forget` with a `MemoryActor`, serialized, so a handle (`m<n>`, never reused) and the near-duplicate check see a table no other write is changing. The service, not the approval, holds the limits: title and body sizes, a stale `rev`, refusal when `redactSecrets` would change the text (registered secrets only, accepted), and a near duplicate (`notDuplicateOf` vouches past it).
- The near-duplicate check (`utils/memory-duplicates.ts`) compares title AND body, bounded by the writer's own view: an agent's run never has another project's or team's entry read or quoted; the user sees every scope. It counts the words both notes share, every one of four letters or more, never chosen ones, and the writer vouches past it. A lesson's body is compared by its rule alone (`utils/lesson-body.ts` owns that format).
- A title takes `MEMORY_TITLE_MAX_CHARS` (160) and is stored whole; a saver is asked for `MEMORY_TITLE_SHOWN_CHARS` (120), since a model cannot count exactly. Every list shows that many through `shownTitle` (twin: the renderer's `shownMemoryTitle`); a read, an edit field and the export keep the whole one. A new list of titles cuts too. The one exception is the lesson rows on the card in the thread, which show the whole title: it often repeats the rule, and Save is pressed right there. A lesson's title has the same limit.
- Review mode (`agentWrites: pending`, user decision): an agent's NEW entry lands `pending`, and its update or forget of an existing one is refused `UNDER_REVIEW`, so reviewed text is never replaced unseen. A match among `pending` entries is named by handle, never quoted. `setStatus` refuses an agent (`USER_ONLY`).
- A forget keeps the writer's provenance, `approvedAt` and what the entry was; a restore puts it back there, so a pending entry waits for review again. A press on a listed entry sends the status it was shown in (`from`): one that moved on is refused `MEMORY_STALE`, so a restore never approves unreviewed text.
- A user's edit makes the entry the user's own. Provenance is a plain copy, never a foreign key.
- Each write publishes `memory_changed` to EVERY client, naming the entry and what the write did, never its text.
- Every other memory route than those named desktop only here is open to paired devices (user decision); a desktop-only one goes in a controller of its own, because `DesktopOnlyGuard` sits on the class.

## Reading

- Only `active` entries are searched or read by an agent. It sees global entries plus its run's project's and team's; each entry is filed in exactly one (`RunPlace`). The place is the daemon's (`scopeOf`), never the caller's word.
- Every tool result is masked with `redactSecrets`, and a whole body is quoted inside a fence with a random name, so a body cannot forge another entry's header.
- `memory_search` matches every word, then any word; `rankSearchCandidates` (`utils/memory-search-rank.ts`) is the one place the order is computed.
- Memory tools are auto-approved everywhere, team members included (`isHostMemoryCall`), because a card per search would make memory unusable.
- Reading stamps `lastUsedAt` through the builder, never a flush (it would move `updatedAt`). Usage is counted per entry and UTC day, only by increments; a failed count never reaches the tool answer or the run start.

## What a run carries

- A new run snapshots the memory once, before its row exists (`runSnapshot` → `Run.memoryIndex`, `Run.nativeMemoryOff`), and every turn reads both off the row, since both join `sessionKey`: nothing saved or switched mid-run restarts it. Until Electron's first push it snapshots nothing. A failed read starts the run without an index.
- The index lists only entries the user wrote, imported or approved by hand, or an auto lesson promoted by agents' marks: an agent's unreviewed entry is reached only through `memory_search` (user decision: a note an agent was steered into saving must not speak in every later run). Approval is of the text: an agent's rewrite of an entry, the user's own included, clears `approvedAt` and `promotedAt`, so it leaves the index until the user approves it again; only a lesson's automatic `refines` keeps the entry's place. `indexable` and `reachExpression` are twins. It is cut on whole lines at `MEMORY_INDEX_MAX_BYTES`, entries matching the first message first.
- Each CLI's own memory is switched off per run only while the shared memory is on and the user switched it off (`nativeMemoryOff`; off by default, turned on by a successful import, so the CLIs' notes are never hidden before they are brought over).
- Settings arrive by push only (desktop only). Off removes the tools from every listing and refuses a kept CLI's call `MEMORY_DISABLED`. No `list_changed` is sent.

## Teams and import

- Deleting a team settles its entries as the user chose (`settleDeletedTeam`). The user's create and edit refuse a slug the library does not hold (`NO_TEAM`), except an edit that leaves an entry under the deleted team it was kept with.
- Deleting a project settles its entries inside `ProjectsService.remove`'s transaction (`MemoryProjectRemovalService`), every statement on `tx` and no write queue. With no choice sent they move to Global; only an explicit `forget` forgets them (user decision), and those, like the ones forgotten before, are filed as global too, so a restore never brings one back under a project that is gone. The delete question counts the already forgotten ones and says so. Entries left by projects deleted before this rule are never moved by themselves (user decision): no run reads them, and the user edits one where it stands or files it elsewhere.
- Import (`MemoryImportService`, desktop only) only READS each CLI's own memory, never a symlink; it never writes, moves or deletes there. A preview key hashes the note's text, so a note edited since is skipped. Ticking a note is the user's review. A note two projects could claim is imported as Global. The AI sort is advice only and writes nothing; every note's title, folder and text is masked with `redactSecrets`, before any cut, on its way to the CLI.

## Clean-up

- Keep (`keptAt`) is the user's only protection (user decision): a batch forget spares a kept row and names it, unless the press was on that very entry (`includeKept`). The least-used list is cold rows only; a row its writer called a rule (`isRule` of `memory_save`, stored as `statesRule`), one nobody said that of either way, one the user wrote, or a `feedback` / `user` one is warned, never hidden, and kept out of Select all (`warnedExpression`, twin `warningOf`). A lesson that rewrites an entry makes it a rule. Whether it is a rule is never read off its words (user decision 2027-01-01); marks stored before that stand. A note's file counts as gone only when it is missing, never when it cannot be read.
- Every forget path stamps through `utils/memory-forget-stamp.ts`, and a batch its own id, so a batch's undo never brings back a row restored or forgotten again by hand. These writes leave `updated_at` alone, so the user's list keeps its order.
- The check for duplicates and contradictions is one-shot questions on a press, never a chat analysis, and the user decides every pair (user decision). Leaving the page ends its queue as Stop does (user decision). A finding stands only when both verbatim quotes are found in the masked text sent; it is pinned to both texts by hash. Bodies are framed as data with markers tagged per question. The run is desktop only (it bills the Mac's CLI); reading and dismissing findings are open to paired devices.
- Merge writes the new entry as the user and forgets the sources in one transaction; any outcome but `created` forgets nothing. Restoring the batch forgets the merged entry.
- Purge (desktop only) takes only a `forgotten` row and leaves a tombstone: text emptied, handle and usage kept, its marks and every finding naming it deleted in the same transaction.
- The automatic sweep (user decision: off by default, forget-only) runs on the daemon's timer only after Electron's first push and once the usage backfill is done, else every entry would look unread. It takes only `active` rows whose creation, edit, approval, restore, last use and last read are ALL older than the user's window, only while memory is on; never a kept or warned row, never in a dormant scope. The count the user confirms comes from the same filter. It never purges and never asks a model.

## Marks (user decisions)

- `memory_feedback` and a reflection's effects are one vote per thread (every member of a team run votes as one; the newest mark wins across sources), only on an entry the run had in front of it (`NOT_SEEN` otherwise). Allowed while the user reviews agent writes: a mark edits no entry. `misleading` counts as not useful; `broken` (the agents had the rule and broke it) is no vote at all.
- The fold (`utils/memory-marks-fold.ts`) counts marks newer than the entry's last restore, and the user's Search only counts as one, so older marks never put a lesson back in the index. Enough net not-useful votes forget ANY active entry as its own batch naming why (unless `removeNotUseful` is off); an auto lesson that is neither approved nor promoted, and that no thread marked helped in `MEMORY_LESSON_EXPIRY_DAYS` since its filing or last restore, expires; enough helped votes with no not-useful one promote it. What a rule forgot is deleted for good after `MEMORY_RULE_PURGE_AFTER_DAYS` unless restored; with `removeNotUseful` off, nothing marks forgot is purged either, while the lesson expiry and its purge go on.

## The usage backfill

It counts, once and off the ready path, only rows created before a durable cutoff taken at the first launch, each run with its marker in one transaction, so no use is counted twice. A run it could not count keeps the pass open for the next launch, since the automatic sweep starts on its done marker.