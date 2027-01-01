---
description: Agent turns and off-turn work — held turn_complete, background commands and delegates, command-end wakes, sub-agent recovery
paths:
  - "apps/daemon/src/v1/agents/**/spawn-cli*"
  - "apps/daemon/src/v1/agents/**/chat.service*"
  - "apps/daemon/src/v1/agents/**/message-send*"
  - "apps/daemon/src/v1/agents/**/run-arrivals*"
  - "apps/daemon/src/v1/agents/**/fold-turn-complete*"
  - "apps/daemon/src/v1/agents/**/compaction-rows*"
  - "apps/daemon/src/v1/agents/**/open-delegates*"
  - "apps/daemon/src/v1/agents/**/open-shells*"
  - "apps/daemon/src/v1/agents/**/background-work*"
  - "apps/daemon/src/v1/agents/**/follow-up-background-work*"
  - "apps/daemon/src/v1/agents/**/*delegate*"
  - "apps/daemon/src/v1/agents/**/command-end-wake*"
  - "apps/daemon/src/v1/agents/**/subagent-recovery*"
  - "apps/daemon/src/v1/agents/**/chat-shells*"
  - "apps/daemon/src/v1/agents/**/failed-turn*"
  - "apps/daemon/src/v1/agents/**/shell-output*"
  - "apps/daemon/src/v1/agents/adapters/*.ts"
  - "apps/daemon/src/v1/agents/**/agent-session*"
  - "apps/daemon/src/v1/agents/**/turn-folder*"
  - "apps/ui/src/renderer/chats/not-sent-messages*"
---
# Agents: turns and off-turn work

## Starting a turn

- A turn never starts in a deleted folder, and a removed worktree is never re-created (user decision). Every CLI turn, and Continue in terminal, takes its folder from `TurnFolderService.folderFor`, which never answers the home folder, `/`, `/Volumes` or a folder holding or inside Geniro's data folder.
- Whoever takes a chat's slot after a turn waits for that turn's ending to be written (`lastEndingWritten`), or the old `completed` lands over the new work, which then reads as done and is archived without a word.
- A person's press is never refused for a sign-in, since one made outside Geniro is invisible until a turn works.
- A message's thread is read in slices, and a Stop, an archive or a delete can arrive between them, with no turn to end yet. Every read before the turn is claimed runs inside `arriving` (`utils/run-arrivals.ts`), and what ends a run's work first awaits `messagesArrived`, or the agent does what the user has just stopped. The run is read again after those slices.

## Holding a turn

- What holds a turn is what each adapter's `backgroundWork.agentNote` promises the agent: change a hold, re-check its note. Never put a hold's bounds in the note. `DELEGATE_HOLD_IDLE_MS` stays under spawn-cli's silence deadline.
- Never run a user-facing claude turn on a stdin-closed process: there claude holds back its own first result, waits on background commands too, and stops its agents after 10 idle minutes.

## Follow-ups and Stop

- A user's message the agent has read is a `message_read` row, twin of the renderer's `deliveryWordOf`.
- Stopping a foreground command (`ChatShellsService.killForeground`): attribute first (only this run's live CLI's processes, never the CLI itself), then only what its session recorded for that call while any of it runs (two commands written alike cannot be told apart by text), then match, then signal the whole tree. A detached command's Stop never matches across the whole table (`daemon-run-processes.md` → Kills).

## Background commands

- Never read the agent's prose to tell whether it waits on a command. Known limit: on cursor a model that thinks long over a running dev server reads as waiting.

## Retry

- A press on a card with a hidden field is never sent again, whatever it sent: Retry, Resend and a trusted folder all refuse it. Never work out from names or values whether a press carried a hidden one. A press stored without the `withheld` key (an older build, a team) is refused once its envelope holds the mask.

## Delegates (sub-agents)

- The end of a cursor turn closes no delegate Geniro can still watch: do not reintroduce a turn-settle closer.
- The ranking that folds which delegates are open from `subagent_info` rows is a twin of the renderer's `subagentBlockStatus`.
