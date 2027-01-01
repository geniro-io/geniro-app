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
  - "apps/daemon/src/v1/agents/utils/carried-compaction-rows*"
  - "apps/ui/src/renderer/chats/compaction-payload*"
---
# Auto-compaction

## The window

- The window a threshold is taken of is never a number parsed from the window choice, never another pool member's reading, and never a reading whose model is not the one the turn announced.

## Inside a turn (ACP driver: cursor)

- Stop the prompt only as the agent starts to speak after a call's end: cursor forgets a result whose prompt is cancelled before its next step.

## Between turns (`utils/auto-compact.ts`)

- Never write `/compact` into a running turn's stdin.
- `withCompactionTurnMark` is a twin of `writtenByCompaction` in the renderer.
- Team members compact right after the filling turn, inside the unit owning the session key, never before a resume and never inside `enqueue`.
