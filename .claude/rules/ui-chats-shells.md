---
description: Chats page — shells and detached commands
paths:
  - "apps/ui/src/renderer/chats/shell-*"
  - "apps/ui/src/renderer/chats/use-open-shell*"
  - "apps/ui/src/renderer/chats/use-steady-shells*"
  - "apps/ui/src/renderer/chats/run-processes*"
  - "apps/ui/src/renderer/chats/use-run-processes*"
  - "apps/ui/src/renderer/chats/process-*"
  - "apps/ui/src/renderer/chats/commands-stopped*"
  - "apps/ui/src/renderer/chats/screen/use-thread-work*"
  - "apps/ui/src/renderer/chats/screen/use-thread-processes*"
---
# Chats — shells

- Detached state comes from the daemon's `shell_open` / `shell_info` rows, never from a text match; `readLaunchHandle` stays strict and anchored at the start of the reply. A failed kill is not a kill.
- Foreground commands are gated on `isSettledRunStatus`; detached ones are not. The whole gate is `shellsByAgent` in `chats/screen/use-thread-work.tsx`, and every count flattens that map.
