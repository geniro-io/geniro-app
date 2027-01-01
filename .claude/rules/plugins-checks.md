---
description: A plugin that runs by itself — the schedule, agent steps, the message to the manager, what a plugin keeps
paths:
  - "apps/daemon/src/v1/plugins/**/plugin-schedule*"
  - "apps/daemon/src/v1/plugins/**/plugin-steps*"
  - "apps/daemon/src/v1/plugins/**/plugin-agent*"
  - "apps/daemon/src/v1/plugins/**/plugin-button-run*"
  - "apps/daemon/src/v1/plugins/**/plugin-messages*"
  - "apps/daemon/src/v1/plugins/**/plugin-items*"
  - "apps/daemon/src/v1/plugins/**/plugin-item*"
  - "apps/daemon/src/v1/plugins/**/plugin-saved-records*"
  - "apps/daemon/src/v1/plugins/**/plugin-install*"
  - "apps/daemon/src/v1/plugins/**/plugin-place*"
  - "apps/daemon/src/v1/plugins/**/plugin-record*"
  - "apps/daemon/src/v1/plugins/**/plugin-step*"
  - "apps/daemon/src/v1/mcp/tools/plugin-item/**"
  - "apps/ui/src/main/schedule-conductor*"
  - "apps/ui/src/renderer/chats/plugin-message-*"
  - "apps/ui/src/renderer/chats/plugin-item-*"
  - "apps/ui/src/renderer/chats/plugin-steps*"
  - "apps/ui/src/renderer/chats/plugin-schedule*"
  - "apps/ui/src/renderer/chats/plugin-check-line*"
  - "apps/ui/src/renderer/notifications/use-plugin-notifications*"
  - "apps/daemon/src/v1/agents/adapters/agent-adapter.ts"
---
# Plugins — a check and what it keeps

## A check: the schedule, the agent step, the message

- **Agent step** (`PluginStepsService`, `AgentAdapter.runStep`): Geniro starts the CLI itself, with no thread, no saved session, no hook and none of the user's settings.
  - A tool the server marks as changing data is refused at `save_plugin`, at the look and at the run, whatever the user's own settings allow.
  - The plugin itself never sees a token, an address or the launch token.
  - A notice about one of the CLI's own servers names an agent's window and leads nowhere: the MCP servers page lists Geniro's alone.
  - What a step's tools returned is kept nowhere. The names of the files handed to a command end in `_FILE` because an author read a bare one as the value itself.
- **Message** (`PluginMessagesService`, `PluginItemsService`): what a check printed becomes numbered items in the manager's chat.
  - **An item's words never reach a model.** They are in no search index, no export, no `read_command_center` answer, no event and no notification.
  - A button on an item takes its values from the stored row it was printed with, never from the client.
  - Start always asks the user, with the exact task and the project: on the item, or on a card when the manager asked for it. The thread is started as the user's own, and the item's answer is written with the request for it, whole or not at all.
  - An item's link opens in the system browser, never in a chat's own pane, whose pages the manager may read.

## What a plugin keeps

- The data command only reads what a plugin keeps, never adds to it.
