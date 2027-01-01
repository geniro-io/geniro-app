---
description: Host tools — an agent's buttons: publish_action and remove_action, stop and command actions, presses in chats and team runs
paths:
  - "apps/daemon/src/v1/agents/**/action-*"
  - "apps/daemon/src/v1/agents/**/action.broker*"
  - "apps/daemon/src/v1/agents/**/chat-actions*"
  - "apps/daemon/src/v1/agents/**/host-action*"
  - "apps/daemon/src/v1/teams/**/team-actions*"
  - "apps/daemon/src/v1/mcp/tools/publish-action/**"
  - "apps/daemon/src/v1/mcp/tools/remove-action/**"
---
# Host tools — agent buttons

- A button is append-only `action` / `action_outcome` rows, never edited. `ChatActionsService` is their one writer and holds the per-run lock every publish, press and dismissal takes. The live set is served as run state's `actions`, never folded by a client.
- Press and dismiss carry no desktop-only guard.

## Command actions

- A command action runs only after the user confirms a dialog showing the exact argv and cwd, on the desktop and the phone alike.
