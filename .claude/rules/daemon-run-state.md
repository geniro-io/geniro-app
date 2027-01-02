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
  - "apps/ui/src/renderer/chats/turn-duration*"
  - "apps/daemon/src/v1/agents/utils/card-holds*"
  - "apps/ui/src/renderer/chats/call-context*"
---
# Runs and runtime columns

- `persistItemAndEmit` clears the entity manager its caller shares, and a change still waiting there for a flush is dropped without an error. So a run's status is one statement (`RunDao.setStatus`), and a member's or a call's row is written through a fork.
- `Run.notes` is the user's alone: never compose it into a turn's instructions.

## Worked time and tools

- A figure that is null was not measured: never serve it as zero.
- `utils/wall-worked.ts`, which measures the turns no CLI timed (ACP), is a twin of the renderer's `scanTurns`.
- The time an answered approval card held a turn is taken out by one rule, `utils/card-holds.ts`.
- The renderer's `chats/call-clock.ts` and `ownToolCallSeqsByCall` are twins of the daemon's figures of a call (`utils/call-clock.ts`).

## Polled spend

- `NodeState.polledSpend` is a ledger per event, never a watermark: the vendor revises charges, so each poll replaces each event's figure.

## Promoted columns and caches

- `Item.payloadId`, `toolNameLower`, `parentToolUseId` and `callId` are filled only by `Item.stampPayloadRefs` (`@BeforeCreate`): never write an item around the entity hooks. `Run.payloadRefsVersion` is stamped through `onCreate`, never a property initializer, which the schema sync would turn into a column default. A change to `PAYLOAD_REF_KEYS` or to how they are filled bumps `PAYLOAD_REFS_VERSION`. No downgrade is supported.
- `RunKindRowsCache` holds only rows of kinds whose payload is never rewritten: `message` never goes through it (`acknowledgeUserMessage` rewrites it), and no reader of it may use the promoted columns.
- `utils/call-membership.ts`, which says in which call's card a row is drawn (`Item.inCall`), is a twin of the renderer's claim pass.
  - A change to that rule bumps `CALL_MEMBERSHIP_VERSION`.
  - Never clear stamps across runs first: a read waits only for its own run's unstamped rows, never for the sweep.

## Item reads

- `CARD_READS`, the rows a page anchors for each call card on it, is a twin of the renderer's folded card and pairing readers: a card without its `running` row reads `pending`, one without its hold's continuation keeps reading `waiting`.
