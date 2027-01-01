---
description: Runs and runtime columns — run, node-state and call-context columns, call clock and membership, wall work, payload refs
paths:
  - "apps/daemon/src/v1/runs/**"
  - "apps/daemon/src/v1/agents/dao/**"
  - "apps/daemon/src/v1/agents/**/run-group*"
  - "apps/daemon/src/v1/agents/**/run-hold*"
  - "apps/daemon/src/v1/agents/**/run-context*"
  - "apps/daemon/src/v1/agents/**/item-call-index*"
  - "apps/daemon/src/v1/agents/**/payload-refs*"
  - "apps/daemon/src/v1/agents/**/wall-work*"
  - "apps/daemon/src/v1/agents/**/call-*"
  - "apps/daemon/src/v1/agents/**/collapse-image-blocks*"
  - "apps/ui/src/renderer/chats/call-clock*"
  - "apps/daemon/src/v1/agents/**/run-teardown*"
  - "apps/daemon/src/v1/agents/**/run-kind*"
  - "apps/daemon/src/v1/agents/**/item-seq*"
  - "apps/daemon/src/v1/agents/**/chat-history*"
---
# Runs and runtime columns

- `run_groups` (sidebar folders) are runtime state in SQLite, not YAML. `Run.notes` is the user's alone and is never composed into a turn's instructions. A notes write names the text it began from (`base`): one begun from notes another device replaced is refused (`saved: false`, with the notes that stand), and the user picks. What is typed stays on its device (`thread-notes-held.ts`) from the first key until the daemon has stored it or the user gives it up, a pick included. Each browser tab writes a record of its own per thread; a tab opened later works on a copy of what another one left.
- Context readings (`Run.contextTokens` / `contextWindowTokens`, `NodeState`, `CallContext`) are LEVELS: a reading that omits a figure never clears it; a compaction clears it (`RunDao.forgetContext`).
- `CallContextDao` inserts only while the calling node still has a `node_state` row (an insert after teardown would orphan a row).

## Worked time and tools

- `workedMs` / `toolCalls` are TOTALS, written by real increments (`NodeStateDao.rememberWork`), never a read-modify-write. The column holds the CLI-reported time only. A turn's tools are added however it ends; delegate tool calls are not counted. Written at every ending and carried on the settle announce, never on activity announces. Null means not measured, never zero.
- A turn the CLI did not time (ACP) is measured by the wall clock from the agent's durable rows (`utils/wall-worked.ts`, twin of the renderer's `scanTurns`), one insert-or-ignore row per turn in `wall_turns`, live and by a boot sweep. No high-water mark, so a turn durable late is still counted. `error` / `turn_cancelled` turns are not measured, but for a chat's boot `error` row dated by the stop.
- Time an answered approval card held a turn is taken out by ONE rule, `utils/card-holds.ts` (paired by payload id, per member and conversation). An unanswered card holds nothing. The CLI's own figures are never rewritten: `heldMs` and `unfinishedMs` (failed and stopped turns) are filed beside them, raise-only, by `HeldWorkService`.
- What is served for members, totals and the export is `servedWorkedMs`: `workedMs + unfinishedMs − heldMs` plus the `wall_turns` sum. Waterfall lanes and the Usage page hold the CLI's own time less card holds (`workedByAgent`, `workedMsOf`), without `wall_turns`; an analysis adds `wall_turns` to its lanes (`laneWorkedMs`), and a team's statistics fill the turns no CLI timed, so nothing is counted twice. Everywhere the renderer never sums turn durations into worked time or spend.
- A call card draws its CONVERSATION's figures, not the member's: `callFigures[]` from the nodes route, tools counted from the rows with `toolCallsThroughSeq`, and a clock that is the conversation's wall time from a `running` row to the status that answers it, less its approval cards (`utils/call-clock.ts`). The renderer adds only its own rows above that seq (`chats/call-clock.ts` and `ownToolCallSeqsByCall` are twins). Live and settled are the one measure.
- **A killed daemon**: the boot row that closes what was working (a member's `status`, a chat's `error`, a dead card's `unanswerable`) is dated by the last sign of work, the later of the run's newest row and the last heartbeat (`lastSignOfWork`), and carries `datedByStop: true`. Every clock counts a stretch up to a row with that mark and never counts the downtime; what came after the last heartbeat (`HEARTBEAT_EVERY_MS`) is lost. A closing row without the mark has no known end and closes unmeasured, as `closeStrayMembers` and an abandoned continuation leave it.
- A stretch the CLI runs by itself is dated by `off_turn_started` and adds its own work at its ending. A chat's open turn's holds and start live in `RunHoldRegistry` and are served on run state, since neither leaves a row; a turn, a stretch or a settle starts them over.

## Polled spend

- `NodeState.polledSpend` is a per-EVENT ledger (the vendor revises charges): each poll replaces each event's figure; never a watermark. A node answers for its sessions, its callees' and their delegates'. One moved to a CLI that prices its own turns keeps its bill, still polled for the conversations its ledger holds and still in the run's total.
- Each conversation is asked of the accounts its entry records, one request per account, and settles only once every one was read whole or has no login (`ACCOUNT_SIGNED_OUT`, never a failed ask), with at least one read. An entry that holds an event stays with its account when a chat switches profile. In `callFigures` a session is billed to the first call naming it.

## Promoted columns and caches

- `Item.payloadId`, `toolNameLower`, `parentToolUseId`, `callId` (`utils/payload-refs.ts`) are filled only by `Item.stampPayloadRefs` (`@BeforeCreate`), so never write an item around the entity hooks. A run reads them only once `Run.payloadRefsVersion` equals `PAYLOAD_REFS_VERSION` (stamped through `onCreate`, never a property initializer, which the schema sync would turn into a column default); until then `ItemDao.payloadRef` falls back to the payload. A change to `PAYLOAD_REF_KEYS` or the rule bumps the version. No downgrade is supported.
- `RunKindRowsCache` holds rows of kinds whose payload is never rewritten; `message` never goes through it (`acknowledgeUserMessage` rewrites it), and no reader of it may use the promoted columns. Its budget is payload characters, never a count of sets. It reads only up to `ItemSeqAllocator.writtenThrough` (a row skipped once is lost to it for good), after `ensureIndexed`, from the start again when `stampEpochOf` moved, and drops a deleted run. Call records (`CALL_RECORDS`) are read `'fresh'` by every reader.
- `Item.inCall` is which call's card a row is drawn in (`utils/call-membership.ts`, twin of the renderer's claim pass): `''` is the run's own flow, NULL is not stamped yet. A `call_started` is filed where its caller speaks, so a callee's call is a card inside its caller's card. It is stamped at the one insert seam (`persistItemAndEmit`).
  - Older rows are stamped by `ensureIndexed` before a conversation read and by a boot sweep; a change to the rule bumps `CALL_MEMBERSHIP_VERSION`. A re-stamp reads one kind at a time from covering indexes and pauses after each batch at least as long as it held the event loop.
  - A read waits only for its own run's unstamped rows, never for the sweep: never clear stamps across runs first. Until a run is done it reads under the previous rule's stamps, and `stampEpochOf(runId)` moves once any changed.

## Item reads

- `GET /v1/chats/:runId/items` collapses base64 image blocks to a line naming them (`utils/collapse-image-blocks.ts`); the stored row keeps them.
- It pages one conversation with `conversation=root` or `call=<id>` (team runs only). A page also anchors the rows each call card on it needs and does not hold (`CARD_READS`, its newest row and tool calls, what closes them, what continued a hold) and the `unanswerable` rows of the page's approval cards, without which a dead card still reads as waiting, the twin of the renderer's folded card and pairing readers: a card without its `running` row reads `pending`, and one without its hold's continuation keeps reading `waiting`. Anchored rows are cut to `CARD_ROW_PREVIEW_CHARS`; an opened card's own page replaces them by id.
- `GET /v1/chats/:runId/calls/:callId/messages` answers a callee's newest own messages (`steps=true`: its newest steps of any kind) and never a tool result or a delegate's row.