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
  - "apps/ui/src/renderer/chats/conversation-work*"
  - "apps/ui/src/renderer/chats/agents-panel*"
---
# Chats — shells

- Every count of running commands flattens `shellsByAgent` (`chats/screen/use-thread-work.tsx`), which holds the whole gate.
