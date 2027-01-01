---
description: Chats page — calls, instances and delegates, the agents a chat called, system chats (analyses, builder and project chats), the run waterfall
paths:
  - "apps/ui/src/renderer/chats/call-*"
  - "apps/ui/src/renderer/chats/pending-agent-calls*"
  - "apps/ui/src/renderer/chats/agents-started-row*"
  - "apps/ui/src/renderer/chats/use-call-*"
  - "apps/ui/src/renderer/chats/use-recent-call-messages*"
  - "apps/ui/src/renderer/chats/working-agent*"
  - "apps/ui/src/renderer/chats/called-agents*"
  - "apps/ui/src/renderer/chats/working-card-parts*"
  - "apps/ui/src/renderer/chats/agents-tile*"
  - "apps/ui/src/renderer/chats/agent-standing*"
  - "apps/ui/src/renderer/chats/agent-instances*"
  - "apps/ui/src/renderer/chats/conversation-work*"
  - "apps/ui/src/renderer/chats/stalled-call-strip*"
  - "apps/ui/src/renderer/chats/stop-call-button*"
  - "apps/ui/src/renderer/chats/subagent-*"
  - "apps/ui/src/renderer/chats/use-delegate-pages*"
  - "apps/ui/src/renderer/chats/transcript-groups*"
  - "apps/ui/src/renderer/chats/durable-transcript*"
  - "apps/ui/src/renderer/chats/prompt-cache*"
  - "apps/ui/src/renderer/chats/agents-panel*"
  - "apps/ui/src/renderer/chats/system-chat*"
  - "apps/ui/src/renderer/chats/before-send-guards*"
  - "apps/ui/src/renderer/chats/use-followed-chat*"
  - "apps/ui/src/renderer/chats/analyze-thread-dialog*"
  - "apps/ui/src/renderer/chats/change-chat-dialog*"
  - "apps/ui/src/renderer/chats/use-change-chat*"
  - "apps/ui/src/renderer/chats/use-setup-model-settings*"
  - "apps/ui/src/renderer/chats/use-thread-analysis*"
  - "apps/ui/src/renderer/chats/run-waterfall*"
  - "apps/ui/src/renderer/chats/use-run-waterfall*"
  - "apps/ui/src/renderer/chats/screen/use-agent-roster*"
  - "apps/ui/src/renderer/chats/screen/use-call-reveal*"
  - "apps/ui/src/renderer/chats/queued-message-store*"
  - "apps/ui/src/renderer/chats/tool-kind*"
  - "apps/ui/src/renderer/chats/block-shell*"
  - "apps/ui/src/renderer/chats/hosted-chat-dock*"
---
# Chats — calls, system chats and the run waterfall

## Calls and instances

- The lead's own turns are never drawn in a block, whatever has loaded or failed (user decision): who leads is read from the run's row (`leadMemberId`) first, never only from the team copy, whose read can be out or fail.
- Never time a wait from the agent's last row.
- The call-message queue is keyed by call block id, because call ids restart per pass.

## What an agent is doing

- What an agent is doing is ONE reading, `AgentStanding` (`chats/agent-standing.ts`), in the words a thread says of itself, on every surface that shows an agent (user decision). Never a second vocabulary.
- A working call offers Stop call in its message box, where a thread's own Stop stands, asked first (user decision).

## Surfaces (user decisions)

- The calls of a turn are rows of ONE card with no header, never a card per call. A row is one line; words stand by the glyph only where they say more than working or done. In an ordinary chat it keeps a second line: what the agent last said, then how its report begins (the daemon's `line`), so a call that ends well moves nothing.
- Agents a chat started that have not begun are rows of the same card at the foot of its thread, saying what they wait for, each with **Don't start**.
- What the row does not say stands under it unopened only where the user acts on it: what the call waits for, why it failed or was stopped, a pool hand-off, a stalled call's buttons.
- Who works is said by the Agents chip at the end of the shelf (user decision) and in Details under Called agents, both drawing the same rows, only once a member has been called, never for the lead alone. The header has no member faces.
- One shelf over the message box holds what the conversation runs and its figures, so nothing moves when a command starts or ends.
- A work block draws the phone's layout in a narrow column too, by container query, never by a measurement in script: opt a `BlockShell` in with `fitsColumn` and write `compact:` / `roomy:` / `tight:`.

## Delegates

- Every list of sub-agents takes one order (`orderSubagentThreads`) and one row (`SubagentRow` / `SubagentFacts`).
- `resultIsOwn` is decided structurally, never by matching a CLI's prose.
- Adjacent sub-agent cards of a turn are one Sub-agents block of rows (user decision).

## System chats

- An analysis, a team builder chat and a project chat open as ordinary chats, never popups or docks (user decision).
- Every way into a system chat goes through `openSystemChat`.
- A page whose file a system chat edits follows it (`useFollowedChat`) and registers a before-send guard (`BeforeSendGuardsContext`), which Chats awaits before every turn it starts there, so the agent reads what the page holds.
