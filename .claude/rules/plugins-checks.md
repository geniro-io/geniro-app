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
---
# Plugins — a check and what it keeps

## A check: the schedule, the agent step, the message

- **The check** is the button `schedule.press` or `message.from` names (a file with both names one button in both, or it is refused), with no `confirm` and no `env`: nobody is there to confirm or to pick a row. **Check now** presses the same button through the same path (`PluginRunnerService.pressed` → `PluginButtonRunService`), so the two never differ.
- **Between its parts** (before each agent step, before the command, before it saves) the run asks again whether the version it began on is still approved, switched on and unchanged. If not, it goes no further, saves nothing and tells the manager nothing; that is no failure. Its values, its message and its end go down in one transaction, so a restart finds a run done or still open, never a message it would write again. An unapproved, changed or switched-off plugin starts no command, no agent step and no request to a server.
- **Schedule** (`PluginScheduleService`): weekdays and at most 6 times an hour apart, in the Mac's local time, only while Geniro runs. A tick a minute, at most two runs at once. The next time is on record from the moment of an Approve or a switch, and a due time is claimed in the write that opens its run. One that cannot start says why in the block (`skipped`). It never runs the data command: nobody may be looking. Of the times missed today only the newest is made up; one of a day past never. A plugin with folders runs once for each project in them, one for every folder once, in the manager's folder. After 3 failures in a row it stops in that place until a check succeeds there or the user switches the schedule or the plugin on again (from off, never by a change of times); a missing sign-in and a used-up limit wait for the user and are no failure. A run cut off by a restart is a failure, made up the same day. It never runs on a stand (`GENIRO_STAND`).
- Main reads `GET /v1/plugins/schedules/waiting` every tick and holds the daemon alive while it says so; an unread answer keeps the hold.
- **Agent step** (`PluginStepsService`, `AgentAdapter.runStep`): Geniro starts the CLI itself, with no thread, no saved session, no hook and none of the user's settings, under the account the step names.
  - Only the tools the step names, and only those the server marks read-only or the user ticked. A tool the server marks as changing data is refused at `save_plugin`, at the look and at the run, whatever the user's own settings allow. A server that changed a tool's mark, or lost the tool, stops the step before the model is asked; one of the registry is asked for the mark again right before each call, on the connection that call takes.
  - A server that does not answer or needs a sign-in is left out: the step reads the others, and a line at the foot of the message says so. The registry's own state counts before the CLI is started. With no server left the step fails.
  - Every other tool of those servers is refused by name, and a CLI whose first line offers the model any tool the step does not name, or that answers without such a line, is ended (`other_tools`): a server's new tool is never usable unseen.
  - A server is one of the CLI's own or, as `geniro:<name>`, one of Geniro's registry, which reaches it over the gateway under a token of that step alone. The plugin itself never sees a token, an address or the launch token.
  - Its answer must match the step's JSON schema; what the tools returned is kept nowhere. The next command reads the answers from the file `GENIRO_PLUGIN_RESULT_FILE`, each `{data}` or `{error}` (the names end in `_FILE` because an author read a bare one as the value itself); with no step answered the command does not run.
  - The look (`look`) starts the CLI, reads the servers' lists and closes it: no model is asked and no tool called. An account connector is let in by its address alone, taken from the CLI's own listing, the one the MCP servers page reads; one whose address is unknown is not met. So neither a look nor a run meets a connector the plugin does not name; only that listing does, when a look finds none read yet. One that is off for every agent (`mcp-registry.md`) is met by none of the three.
  - Every step of a button and its command end within an hour together, checked in the file: the clients wait no longer.
  - Spend is filed as `SideSpend` `plugin` (`daemon-stats.md`).
- **Message** (`PluginMessagesService`, `PluginItemsService`): what the check printed becomes numbered items in the manager's chat. No new or open item, no message. An answered item comes back only with a new `mark`; a new message closes the one before it in the same place; at most 6 a day per place.
  - **An item's words never reach a model.** The transcript row holds only ids, and the items are read by the renderer from `GET /v1/plugin-messages/:id`. The manager is told a message's handle, its plugin's name and how many items it has; `plugin_item` answers it with numbers and codes, and acts only on the user's own words of that turn that name the item by number (`daemon-host-tools-threads.md`). They are in no search index, no export, no `read_command_center` answer, no event and no notification.
  - A button on an item takes its values from the stored row it was printed with, never from the client. Presses of several items wait for each other instead of being refused.
  - Start always asks the user, with the exact task and the project: on the item, or on a card when the manager asked for it. The thread is started as the user's own, and the item's answer is written with the request for it, whole or not at all.
  - A state the user must end (a sign-in, a limit, a stopped schedule) is told once in the manager's chat, until it changes.
  - An item's link opens in the system browser, never in a chat's own pane, whose pages the manager may read.

## What a plugin keeps

- A button's command and its agent steps read the values from `GENIRO_PLUGIN_DATA_FILE` and add to them by lines in `GENIRO_PLUGIN_SAVE_FILE` (`utils/plugin-saved-records.ts`): saved in one transaction after the command ended well, or not at all. The data command only reads.
- Values belong to one life of the plugin (`plugin_installs`) and to a project, or to none for a plugin set to every folder. A plugin never reads another's. Two projects may share a folder, so results, presses and runs are kept by project too, never by folder alone.
- A life ends when Geniro finds the folder gone, or a folder made since the last approval that holds something else; whatever is saved under that slug later begins a new one, with nothing. Geniro and an editor change files in place, which ends nothing.
- Deleting a plugin keeps them unless the user ticks the box, and a delete names the life it was shown (`dataId`), so it never takes the values of a plugin that came in its place; Settings → Storage lists what is kept, a removed plugin's too, and deletes it on a press.
