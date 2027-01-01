---
description: Team call runtime — call tokens, the call broker, the agent pool and cooldowns, call-tool admission
paths:
  - "apps/daemon/src/v1/teams/**/call-broker*"
  - "apps/daemon/src/v1/teams/**/team-executor*"
  - "apps/daemon/src/v1/teams/**/pool-cooldowns*"
  - "apps/daemon/src/v1/teams/**/agent-pool*"
  - "apps/daemon/src/v1/teams/**/turn-semaphore*"
  - "apps/daemon/src/v1/teams/**/callee-*"
  - "apps/daemon/src/v1/teams/**/caller-key*"
  - "apps/daemon/src/v1/teams/**/open-call-work*"
  - "apps/daemon/src/v1/teams/teams.types*"
  - "apps/daemon/src/auth/call-token*"
  - "apps/daemon/src/v1/agents/**/call-seed*"
  - "apps/daemon/src/v1/mcp/tools/*-agent/**"
  - "apps/daemon/src/v1/mcp/tools/list-agent-threads/**"
  - "apps/daemon/src/v1/agents/utils/call-title*"
  - "apps/daemon/src/v1/teams/utils/parallelism*"
  - "apps/ui/src/renderer/chats/agent-event-payload*"
  - "apps/ui/src/renderer/chats/wake-payload*"
  - "apps/ui/src/renderer/teams/account-switches*"
  - "apps/daemon/src/v1/teams/utils/config-dir-redaction*"
---
# Team call runtime

Never wake a node in a fresh process with no session.

## Starting a call

- The call token never goes on argv and never into a file in the worktree.
- Do not reintroduce a cursor trust probe, a `.cursor/mcp.json` merge or a `cursorCalls` capability.
- A title made from a message is its first sentence, never told apart by a list of labels (user decision).
- Every reader of a stored title goes through `callStartedTitle`, and a client draws the served `title`, never reading the brief for one. A stored title that is its message's first line is treated as derived, a caller's own included (user decision).
- Install the process closer after `startTurn`; rebind the off-turn sink every turn.
- Claude turns that can ask questions spawn in ask mode, with the daemon approving the plain permissions of an `auto` member: bypass mode strips AskUserQuestion.
- cursor `cursor/ask_question` must never be declined `-32601` (cursor would replay it as permissions that `auto` approves).

## Slots and waits

- The active-turn cap is one number for every team, read live from the pushed settings and never above `MAX_PARALLEL_AGENTS` (user decision). A run a Mac started on this server goes by the limit of that Mac (`agentsAtOnceOf`). A turn that unblocks is counted again without waiting: making it queue for a slot deadlocks the run.
- A question its caller was woken with stays open while anything else will still start that caller again (`CallBroker.willWake`; user decision). With nothing left it is released, and the callee is told that no answer is not permission.

## What an open call is doing

- A silent call reads `stalled` until its callee produces anything, and is never settled by the silence (user decision).
- The user's Stop call, Resume and trust presses are open to a paired device. Stop call works on any running call (user decision). Stop call and Resume settle through the broker's own cancel (`stopCall`), never through a signal to a process the daemon did not confirm.

## A callee's turn that ends early

- Never hold a call for work its callee's process does by itself on a CLI that does not report the end of such work (`backgroundWork.stretchEndUnreportedReason`): the call would hang until the process is reaped.

## Results, cancels and messages

- In a row about another call, that call's id rides nested keys, never the top-level `callId` (`CallNoticeRowWire`, twins `agent-event-payload.ts` and `wake-payload.ts`), or it is drawn as a stray block.
- A conversation already in a turn gets only a short notice and collects with `await_agent`: no CLI proves reliably that it read a mid-turn message.
- The results of a wake are a promise, because `noteCalleeSettling` wakes before the envelope exists; the promise must stay off the write chain.
- Every wake that carries reports must end in `taken`, `returned` or `busy`, or the reports are held for good.
- A wake counts as read only on the CLI's echo of the prompt, where it reports one: a kept process may still be ending work of its own, so neither its words nor its `turn_complete` prove anything.
- A crash between the CLI reading a report and the `await_collected` row sends the report once more: repeated then, never lost.
- Never put a wake's results in a transcript row.
- Any new await on the way to a member's spawn goes through `preparing`, and the stop is asked once more in the same tick as the spawn: a Stop or a `cancel_agent` must reach a turn that has no handle yet.
- A failed call's `resetsAt` reaches the caller verbatim.
- Cache facts never go into the "May call" block: it is hashed into `sessionKey`.

## Surviving a restart

- The stop that cuts a continued call off AGAIN decides (user decision): after a `quit` or a crash continuation the user chose, it continues every time; a `self-update` or `restart` fails it `CALLEE_FAILED[daemon_restart]`, so no loop runs with nobody acting.
- The team Stop stops the run's monitors.

## Agent pool (`TeamMember.pool`)

- A `member` the caller names is a PREFERENCE, never a pin (user decision).
- The history and brief handed to the next pool member go through `redactSecrets`.
- `calleeSummary` never names a member's config directory (it goes to the caller's provider).

## A member's MCP servers

- Claude: its variadic `--disallowedTools` always carries `Monitor`, which geniro's `monitor` replaces. codex: overrides go only to names its config defines, since an unknown name fails `thread/start`.
- `accountSwitchesOf` (`utils/agent-pool.ts`) is the one reader of a member's switches, twin of the renderer's `switchesOn`. Accounts are compared by the folder on disk (`sameAccount`), never by its spelling: a miss turns connections back on. A second agent makes a chat a team kept in this chat alone, for good, and what the saved agent's file had switched off is written into that copy (user decision). Whatever swaps or hides profile folders (`config-dir-redaction.ts`) covers `mcpByAccount` too.
- An open run reads its members' switches where they are kept, at each reply; its own snapshot answers only where nothing saved holds the member or the file cannot be read (user decision).
- Nothing offers a new `mcpAllowed` list, and the daemon never rewrites a stored one (user decision).

## Prompt-cache keep-alive

A warm-up runs with every tool blocked, is registered in `ProcessRegistry` and writes no item. Claude's tool block is a hook, so `disableAllHooks: false` goes in the same `--settings`, or a user who switched hooks off would let the warm-up run tools.
