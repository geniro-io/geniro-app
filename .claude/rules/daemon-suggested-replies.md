---
description: Suggested replies — who writes them, when a model is asked, what is counted
paths:
  - "apps/daemon/src/v1/suggested-replies/**"
  - "apps/daemon/src/v1/agents/**/thread-excerpt*"
  - "apps/ui/src/main/suggested-replies-config-push*"
  - "apps/ui/src/renderer/chats/suggested-reply*"
  - "apps/ui/src/renderer/chats/use-suggested-reply*"
  - "apps/ui/src/renderer/settings/suggested-replies*"
---
# Suggested replies

`v1/suggested-replies`: the user's likely next message, asked for by a client that shows the thread. The daemon never asks by itself, so a thread nobody looks at spends nothing.

## Who writes

- Only the model the settings name (user decision: no model is ever picked for the user). `chosen` writes for every thread; `thread` and `light` run on the CLI, model and account of the member that spoke last, pool included, and say nothing when that account is not certain: the text must not reach an account the thread did not run on.
- Only what is known counts against a chosen model (`utils/writer-state.ts`): an unread list, an unread login and a dead network never raise the Settings alert. A spent allowance raises no count: the row names the account and the reset, and General carries a triangle (user decision 2026-12-31). `GET status` starts no CLI.
- A `chosen` writer follows the stand-in the user put in its account's place (`daemon-lessons.md` → _What an account stops_), on its own model; `thread` and `light` never do.
- Three refusals in a row are `not_answering`; the writer is still asked, after a growing pause, and one answer clears it.
- A chosen writer carries an effort, parameters and an account; `thread` and `light` run with no effort and no parameters, on the speaker's account. A parameter is offered only where the adapter lists it in `oneOffParameters`, and no context window is, an ask reading a bounded excerpt. An effort the CLI no longer accepts runs on its default.

## When a model is asked

- One request for each answer of the agent and each writer of it (`writerKey`: model, effort, parameters, account), keyed by the run and the newest row of its own conversation, shared by every device and held in memory, "nothing" and a failure included. A reason that can go by itself (no model yet, near the limit, a pause, the day's cap, no free slot in time) is not held.
- The thread is read again right before the request and right before the answer goes out: a suggestion never outlives a new message, turn or card.
- An answer on a card relayed from another chat is the user's word: no suggestion until this chat's agent writes again. The excerpt says only that it happened, never the question or the answer, which could reach an account that thread never used.
- A run is only read: `updatedAt`, the unread mark and the list order never move for it.
- An ask with an effort waits `EFFORT_ASK_TIMEOUT_MS`. The wait for a slot and the ask end within `ANSWER_WITHIN_MS`, under the phone gateway's `suggestedReplyMs` and the renderer's `SUGGESTED_REPLY_TIMEOUT_MS`. Clients are told of every settings change, the status the same, so a reply written the old way comes down.
- An answer is shown from `SUGGESTED_REPLY_MIN_CHANCE` on: 30% until the user's review of the figures on 10 January 2027 (user decision 2026-12-31).
- At most two requests at once and `ASKS_PER_DAY` a day. After `UNUSED_BEFORE_REST` shown in a row with none used, only every `RESTING_EVERY`th answer is asked about, until one is used.

## What is kept

- No text of a suggestion or of a thread is written anywhere, the log included. `suggested_reply_days` holds counts by day, agent, model and the ten the model's percentage fell in; an outcome of one suggestion counts once. Taking or hiding one goes to every device as `suggested_reply_closed` with its id, so none goes on offering it.
- The money is a `SideSpend` with purpose `suggested_reply` (`daemon-stats.md` → Money).

## On screen

- `useSuggestedReply` is the one client; a surface with its own composer passes it what it knows and hands `MessageComposer` the `suggestion` it returns. It asks only while somebody looks at the thread with an empty field, and draws nothing about a request under way or a reason for none. A settings change, or a lost connection coming back, takes down what is drawn at once; it is asked for again only where somebody looks.
- The text is a layer over the field, never its placeholder: the field, the transcript and the row of controls keep their size and place while a suggestion comes, stands and goes.
- A press only puts the text in the field; a key still held from that press sends, stops and moves nothing. On a touch screen Use never raises the keyboard.
- What stands in the way of suggestions is said in Settings alone, with a count on it (user decision), never over a thread.
- A model is called by the name its agent's list gives it, never by an id the list can name. The chosen one keeps that name in the settings (`chosen.modelName`), so the warning and the picker still call it alike once the list drops it; the daemon is not sent it.
