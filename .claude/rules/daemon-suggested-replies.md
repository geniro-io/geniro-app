---
description: Suggested replies — who writes them, when a model is asked, what is counted
paths:
  - "apps/daemon/src/v1/suggested-replies/**"
  - "apps/daemon/src/v1/agents/**/thread-excerpt*"
  - "apps/ui/src/main/suggested-replies-config-push*"
---
# Suggested replies

`v1/suggested-replies`: the user's likely next message, asked for by a client that shows the thread. The daemon never asks by itself, so a thread nobody looks at spends nothing.

## Who writes

- Only the model the settings name (user decision: no model is ever picked for the user). `chosen` writes for every thread; `thread` and `light` run on the CLI, model and account of the member that spoke last, pool included, and say nothing when that account is not certain: the text must not reach an account the thread did not run on.
- Only what is known counts against a chosen model (`utils/writer-state.ts`): an unread list, an unread login, a spent allowance and a dead network never raise the Settings alert. `GET status` starts no CLI.
- Three refusals in a row are `not_answering`; the writer is still asked, after a growing pause, and one answer clears it.

## When a model is asked

- One request for each answer of the agent, keyed by the run and the newest row of its own conversation, shared by every device and held in memory, "nothing" and a failure included. A reason that can go by itself (no model yet, near the limit, a pause, the day's cap) is not held.
- The thread is read again right before the request and right before the answer goes out: a suggestion never outlives a new message, turn or card.
- A run is only read: `updatedAt`, the unread mark and the list order never move for it.
- At most two requests at once and `ASKS_PER_DAY` a day. After `UNUSED_BEFORE_REST` shown in a row with none used, only every `RESTING_EVERY`th answer is asked about, until one is used.

## What is kept

- No text of a suggestion or of a thread is written anywhere, the log included. `suggested_reply_days` holds counts by day, agent, model and the ten the model's percentage fell in; an outcome of one suggestion counts once.
- The money is a `SideSpend` with purpose `suggested_reply` (`daemon-stats.md` → Money).
