---
description: Auto-compaction — the percent setting, the CLI control, the compaction inside a turn, the between-turn compact, the first-turn window
paths:
  - 'apps/daemon/src/v1/agents/**/auto-compact*'
  - 'apps/daemon/src/v1/agents/**/first-turn-window*'
  - 'apps/daemon/src/v1/agents/**/compaction-rows*'
  - 'apps/daemon/src/v1/agents/**/context-window*'
  - 'apps/daemon/src/v1/agents/adapters/**/*context-window*'
  - 'apps/daemon/src/v1/teams/**/team-executor*'
  - 'apps/ui/src/renderer/chats/auto-compact*'
  - 'apps/daemon/src/v1/agents/**/partial-stream*'
  - 'apps/daemon/src/v1/agents/adapters/acp/**'
---

# Auto-compaction

One number, `autoCompactPercent` (10–95, null = never), per chat or member. Asked of the CLI where it has a control, performed by geniro where it has none.

## The window

- The threshold is that of the pool member that runs the turn, on its own model's window. The window is the conversation's last reading, else the model's known one (`utils/first-turn-window.ts`): never a number parsed from the window choice, never another pool member's reading, never a reading whose model is not the one the turn announced (`isOwnReading`).
- claude: `--autocompact` with the threshold plus its buffer (not `CLAUDE_AUTOCOMPACT_PCT_OVERRIDE`), part of `sessionKey`, dropped outside 100k–1M.

## Inside a turn (ACP driver: cursor)

- `session/cancel`, a summary prompt, `session/new` in the same process, then one prompt with the summary, the turn's own prompt verbatim, the follow-ups it had already taken and those that waited. The owner sees one turn.
- Stop the prompt only as the agent starts to speak after a call's end, with no call, card or background sub-agent out: cursor forgets a result whose prompt is cancelled before its next step. After `COMPACTION_SPEECH_PATIENCE` silent ends, stop at a call's end and restate the results.
- No summary or no new session: the turn goes on in the old one with a warning, tried again only after regrowth. The new `session` id is told only once that session has a reading of its own; a turn stopped before that returns to the old one.

## Between turns (`utils/auto-compact.ts`)

- After a `completed` settle it sends `/compact` through `sendMessage` and writes its row only once that has taken. Never write `/compact` into a running turn's stdin.
- A geniro-command turn never re-arms it; no re-compaction until regrowth (`AUTO_COMPACT_REGROWTH_FRACTION`).
- `compactingRuns` / `compactingNodes` refuse follow-ups `RUN_BUSY`. A carried compaction retires the kept process.
- The turn's own messages are held: a completed one writes the summary as ONE `system` row (`compaction` marker, `conversationReplaced`) and settles as housekeeping (no unread mark, banner or summary); any other ending writes what was held as the messages they were.
- Every row written meanwhile carries `compactionTurn: true` (`withCompactionTurnMark`, applied in each service's one `persist`), but the user's message, the ending, an `approval_request` and a failure. Twin: `writtenByCompaction` in the renderer. `record_outcome` records nothing while it runs.
- Team members compact right after the filling turn, inside the unit owning the session key, never before a resume and never inside `enqueue`.
- A team lead's typed `/compact` is its own turn on the member holding the conversation (`beginTypedCompaction`: no pool hand-on, refused while the lead is in a turn). A CLI compacting in place that owes history after an account move takes the ordinary path, which carries the session first. The threshold baseline moves only when something was compacted: a CLI that answers in prose leaves automatic compaction armed.

## A CLI's own compaction

- `context_compacted` (main thread only) announces `COMPACTING_ACTIVITY` until its ending; for a team, only for a member's own conversation. Its `started` retires the live tail, since codex drops the reply it was streaming.
