---
description: Auto-compaction — the percent setting, the CLI control, the compaction inside a turn, the between-turn compact, the first-turn window
paths:
  - "apps/daemon/src/v1/agents/**/auto-compact*"
  - "apps/daemon/src/v1/agents/**/first-turn-window*"
  - "apps/daemon/src/v1/agents/**/compaction-rows*"
  - "apps/daemon/src/v1/agents/**/context-window*"
  - "apps/daemon/src/v1/agents/adapters/**/*context-window*"
  - "apps/daemon/src/v1/teams/**/team-executor*"
  - "apps/ui/src/renderer/chats/auto-compact*"
  - "apps/daemon/src/v1/agents/**/partial-stream*"
  - "apps/daemon/src/v1/agents/adapters/acp/**"
---

# Auto-compaction

- **AUTO-COMPACTION** — asked of the CLI where it has a control, performed by geniro where not: inside a turn (the ACP driver) and between turns. One number: `autoCompactPercent` (10–95, null = never) per chat or node.
- claude: `--autocompact <threshold + 33k buffer>` (not `CLAUDE_AUTOCOMPACT_PCT_OVERRIDE`). The window is the conversation's last reading (live, then row; the executor seeds `nodeWindows` from `node_state` each pass), and before any reading the turn's model's known window (`utils/first-turn-window.ts`), so the flag is there from turn one: the id the CLI runs the name as under that profile (`AgentAdapter.resolveModel`; claude asks its own `initialize`, cached per profile and version), then that id's measured window at the window choice, then the catalog's (models.dev `limit.context`) only where the adapter declares `listPrice.catalogWindows` (claude yes, codex no) and never for a `[1m]`-style variant. Never a number parsed from the window choice. A reading whose model is not the one the turn announced (a delegate out-spending it in `modelUsage`) is not the conversation's window and is never stored as one, in a turn or between turns (`PartialStreamService.isOwnReading`). It joins `sessionKey`; outside 100k–1M the flag is dropped. cursor has none.
- The threshold is the one of the pool member that runs the turn, on its own model's window: a call another pool member answers never takes the member row's reading, and is armed from its model's known window like a first turn. `TurnAutoCompact.windowTokens` is null when nothing knows the window; the percent still travels.
- Inside a turn (`AcpTurnDriver.startCompaction`, for an adapter that passes `AcpSessionOptions.compactionPrompt` and a `readContext`: cursor; grok reports no window): `session/cancel`, a summary prompt in the same session, `session/new` in the same process, then one prompt with the summary, the turn's own prompt verbatim, the messages it was given and those that waited. The owner sees one turn: `context_compacted`, the summary as its row, a new `session`.
  - It stops the prompt only as the agent starts to speak after a call's end, with no call, card or background sub-agent out: cursor forgets a result whose prompt is cancelled before its next step (measured on 2026.12.14-b001b4d, the model reads that call as interrupted). An agent that never speaks between calls is stopped at a call's end after `COMPACTION_SPEECH_PATIENCE` of them, and the results it would lose are restated in the summary prompt.
  - No summary or no new session: the turn goes on in the old one with a warning row, and is tried again only after regrowth (`AcpSession.contextBaseline`). The owner is told the new `session` id only once that session has a reading of its own, which cursor writes with its first checkpoint; a turn stopped or failed before that goes back to the old session (`AcpSession.holdReplaced`), since cursor keeps no prompt it had not saved.
- Between-turn rule (`utils/auto-compact.ts`): after a `completed` settle, it sends `/compact` through `sendMessage` and writes its row only once that has taken.
  - A geniro-command turn never re-arms it.
  - `compactingRuns` refuses follow-ups `RUN_BUSY` with a per-turn token.
  - Baseline: the first reading after a compaction, one inside a turn included; no re-compaction until regrowth (`AUTO_COMPACT_REGROWTH_FRACTION`).
  - A carried compaction retires (marks) the kept process. Its CLI reports no compaction, so the daemon announces `COMPACTING_ACTIVITY` for the whole of its turn.
  - Its turn's own messages are held and their words are not streamed to the live plane (`utils/carried-compaction-rows.ts`, chat and team alike; a team member's auto-compaction notice is written just ahead of the summary row): a completed turn writes the summary as ONE `system` row with the `compaction` marker (`postTokens: null`, `trigger` `manual` for a typed `/compact`, `auto` for the rule) and `conversationReplaced`, ahead of its ending, and that turn settles as housekeeping (no unread mark, no banner, no summary); any other ending writes what was held as the messages they were. Every row a `/compact` turn geniro started writes — the agent's own steps and a script's calls (the chat's and the team's code-mode sink, while `compactingRuns` / `compactingCallers` hold it) — but its ending and an `approval_request` carries `compactionTurn: true` (`compactionTurnMark`), so no client reads those steps as new messages (twin `writtenByCompaction` in the renderer). While it runs `record_outcome` marks no answer and records no thread outcome (`RunOutcomeSink.compacting`, `COMPACTION_RECORDS_NOTHING`).
- Team nodes compact right after the filling turn, inside the unit owning the session key (`launchNode` / `launchCalleeTurn` / `continueNode`), never before a resume and never inside `enqueue`. `compactingNodes` refuses follow-ups. cursor's carried summary is held per session key in memory.
- Never write `/compact` into a running turn's stdin.
- A CLI's own compaction (`context_compacted`, main thread only) announces `COMPACTING_ACTIVITY` (`utils/event-to-item.ts`) from `started` until its ending: a chat for the run, a team only for a member's own conversation (never a callee's: the run's phrase is drawn in the root flow), taken down at the turn's end too. Its `started` retires the owner's live tail, since codex drops a reply it was streaming when it compacts mid-turn and never completes that item.
