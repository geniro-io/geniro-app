---
description: Custom plugins — the plugin folder and its page, approval by exact copy, where a plugin shows, the command runner, buttons, save_plugin and read_plugin, the block and the line above the composer
paths:
  - "apps/daemon/src/v1/plugins/**"
  - "apps/daemon/src/v1/mcp/tools/save-plugin/**"
  - "apps/daemon/src/v1/mcp/tools/read-plugin/**"
  - "apps/daemon/src/v1/agents/**/plugin-proposal*"
  - "apps/daemon/src/v1/agents/**/host-plugin*"
  - "apps/ui/src/renderer/chats/plugin-*"
  - "apps/ui/src/renderer/chats/use-plugin-runs*"
  - "apps/ui/src/renderer/components/plugin-summary*"
  - "apps/ui/src/renderer/project-plugins/**"
  - "apps/ui/src/main/plugin-site-admission*"
  - "apps/ui/src/renderer/settings/plugins-*"
  - "apps/ui/src/renderer/settings/plugin-data-*"
  - "apps/ui/src/renderer/notifications/use-plugin-notifications*"
  - "apps/daemon/src/v1/mcp/tools/plugin-item/**"
---

# Plugins

A Geniro Plugin is a folder with one shell command and a view or a page of its JSON result, shown as a block in the chat's right panel and, by its summary, in a line above the composer. It may also run a button of its own on a schedule, read MCP servers through an agent step, keep values between runs and write to the manager's chat (user decision 2026-12-27). A plugin's page runs only in a closed frame, never in the app window (user decision 2026-12-26). Limits of the command call: `network-constraints.md` item 9; of an agent step: item 10; of the page's network: item 11.

## The folder

- `<userData>/plugins/<slug>/` (slug `^[a-z0-9][a-z0-9-_]*$`): `plugin.yaml`, the page and its files, newest 20 backups per slug in `.backups/`. The folder is never kept in SQLite or settings.json; what a plugin keeps, writes and last ran is (_What a plugin keeps_). Fields and bounds: the schema in `v1/plugins`; a `format` this build does not know is `invalid`, never read as an older one.
- Regular files only, bounded in number and size (`plugin-folder.ts`); a symbolic link makes the plugin `invalid`. `.DS_Store` is no part of it.
- Exactly one of `view` and `page`. `sites` needs a `page`, `places` needs a `summary`.
- In the app only `plugin.yaml` is edited (user decision 2026-12-26); the other files are changed by an agent or by hand.
- `command` is one line with no control, invisible or bidi character.
- The view is validated as an A2UI surface plus plugin rules: a Button names a declared button, its functionCall is only `openUrl`, input components and Modal are refused. Every refusal names a pointer and a reason.
- A write keeps the user's comments.
- A folder that does not read is moved whole into `.backups/`, never copied from its reading or written through a link: the reading lacks what made it no plugin. One plugin that cannot be read never fails the list of the others.

## Approval

- A plugin is `approved` only when its folder equals the copy `.approved/<slug>/<hash>/` that `.approved/<slug>/current` names; otherwise `unapproved` or `changed`, and nothing of it runs. A changed mode alone is no change. The command, the buttons and the page all come from that read-only copy, never from the live folder, which the command could have rewritten.
- `hash` names the folder's version. `contentHash` leaves out `places` and the schedule's switch, days and times: an approval that changes only those keeps the results, the page's address and an open page. Both are the user's to change by a press, which approves the file it writes; which button the schedule presses is not.
- An approval of a plugin with agent steps also takes a snapshot of what their servers said of the tools (`.tools.json`, `utils/plugin-agent.ts`), with the unmarked tools the user ticked as only reading. It holds for the exact steps it was taken for; without it no step runs.
- A write the user makes by a press goes folder first, approved copy next, `current` last, each atomically: a crash leaves the old version or the new one, never a mix.
- Exactly what the card held is saved: its files are copied to `.proposals/<id>/` when it is raised, and go with the card, whatever ends it. Files that no longer match the card's hash are neither shown nor saved (`PLUGIN_PROPOSAL_CHANGED`).
- The user's own edit (`PUT …/file`) writes `plugin.yaml` only, never the approved copy (user decision), never creates one, and refuses a moved hash (`PLUGIN_CHANGED`). Approve refuses one too.
- No file watcher: hand edits are found by comparing on every read.
- Reads and writes of one slug go through one queue (`PluginStoreService.serialized`): a read in the middle of Geniro's own write would call the plugin `changed`, shut its page and reload it. The queue only orders them; every read still compares the folder with the approved copy.

## Folders

- A run matches when its folder or its root (a worktree's main repository, a card's folder) lies inside one of the plugin's folders, compared by real path, case-insensitively. Empty `folders` = everywhere; a run with no folder gets no blocks. Otherwise `PLUGIN_FOLDER_MISMATCH`.

## The page

- The daemon builds one HTML document from the approved copy, its styles, scripts and pictures written in, and serves it at `/v1/plugin-pages/:id` by a 256-bit key; it holds no data. `renderer/chats/plugin-page-frame.tsx` and `utils/plugin-page-script.ts` are twin parsers of its messages, over the frame code published pages use.
- Scripts run by the hash of their text (`script-src`), so what runs is what was approved. A handler written in the HTML, a remote script or stylesheet, or a script that imports what it names (user decision 2026-12-27: refused, neighbouring files are not bundled in) makes the plugin `invalid`: it would otherwise fail in silence. A dynamic import with a computed address, or of a bare name, is let through: one-file bundles such as pdf.js hold one they never reach, and one that does run fails in the page.
- The page is read in the daemon's own process, so its cost is bounded by its size: elements nest at most 512 deep, and the scan of its CSS is linear.
- One id per plugin, built page and network state for the daemon's life, *open* with its sites only while approved and on, *shut* otherwise. An id made on each read would reload the page in the middle of a press. The frame is keyed by it: a reused window leaves every button dead.
- A page is framed at the block's own width (336px in a 360px column) with nothing round it, the width its author is told; so its focus ring is drawn inside each control.
- A preview (a waiting card, Review) has an id of its own, is always shut, gets only the agent's `sample` and never presses or opens a link. Real data never enters an unapproved page, and a paired device gets a picture of it (`renderPluginPicture`), never its key.
- A press leaves the page only by the private port Geniro's script took before the page ran, on a click the browser marks as the user's, with the `at` of the data it was drawn from; the host refuses one drawn from older data.

## Running

- `["/bin/sh", "-c", command]` through `runManagedCommand` with `endGroupOnExit` (buttons too: nothing a command started outlives it), label `plugin:<slug>`, no run-tag env: a plugin's command is not the run's work.
- Single flight per (slug, folder), whichever place asked; the last result is in memory only. A folder is always named by its real path, or a run that nobody pressed misses the block that shows it. The command and the buttons get `GENIRO_PLUGIN_DIR`, the approved copy.
- `force` (↻, Try again) always runs. Otherwise the cached result answers while younger than `refresh_minutes`, counted from when its run STARTED.
- A button's end outdates the run in flight and the cached result: whatever is asked afterwards starts its command after the press, or the block shows what the button just changed as unchanged. Such a request waits out one outdated run at most, whatever is pressed meanwhile, so two longest commands bound its answer; the gateway's and the renderer's deadlines (`pluginRunMs`, `PLUGIN_RUN_TIMEOUT_MS`) stand above that.
- A block carries its file's hash. A client that sees an approved block on a new hash drops the old command's data and runs again, unless only `places` changed; an unapproved one keeps its last data on show.
- stdout must be JSON; a failed run is a result with its `error`, never a thrown error. stderr and errors pass `redactSecrets` and are cut.
- A failed result carries the data of the last run of the same file text that worked. The block draws it dimmed and inert, and a press over it is refused `PLUGIN_DATA_CHANGED`: no command runs on data that may be old.
- Checks at run and press, in order: folder (for a project also the folder the client showed, a named folder and the `project` place), `PLUGIN_NOT_APPROVED`, `PLUGIN_DISABLED`.

## Buttons

- Commands and buttons come only from the approved file, never from command output; the data reaches a button only as env values, read by the daemon from its own cached result, never from the client, except the text typed on a plugin's page, taken only for a button with `confirm: true` and shown in its confirmation. Env names match `^PLUGIN_[A-Z0-9_]{1,57}$` only: `buildChildEnv` merges extra keys last, so any other name would let the data pick what runs.
- `dataAt` is when the user read the data; a cache that moved on, or that an earlier text of the file produced, refuses `PLUGIN_DATA_CHANGED`. A value the data lacks refuses the press (`PLUGIN_NO_DATA`), never runs it with an empty variable; so does one over 1024 characters or with a NUL. One press at a time per (slug, button, folder).
- The daemon keeps each button's latest press per (slug, button, folder), running or ended, in memory only; the blocks carry it and `plugins_changed` announces both moments. A client shows the outcome from there, so a lost answer, a closed panel or a thread switch never loses it, and a press whose answer was lost is never called failed.
- A Button inside a list template cannot say which row was pressed, so `save_plugin` refuses it and a press of one in a file written before that is refused `PLUGIN_ROW_BUTTON`; the block still draws. A link in a row is fine. On a page the row is the press's own `item`: an `env` pointer with a `*` needs one (`PLUGIN_ROW_REQUIRED`), and the confirmation and the outcome name it.
- `plugin-button:` counts as work; data runs do not. Confirmation is the renderer's: it shows the command and the values it takes, and presses with the `dataAt` it was asked over; the daemon runs a press it is sent.
- Routes carry no `DesktopOnlyGuard` (user decisions); only Show file in Finder is desktop only. A plugin runs in two places (user decision 2026-12-26, which replaces "no run outside a chat" of 2026-12-01): in the chats of its folders, in the thread's folder; and for a project, once, in the project's own folder and never in a thread's worktree, when its approved `places` names `project` and the project's folder, or the repository it is a worktree of, lies in one it names. One for every folder does not run there. The plugins of all projects stand in the manager's chat, in its line above the composer and its Plugins tab, grouped by project (user decision, 13), and run only while that chat is on show: it stays mounted when hidden, so never key a run to its mount.

## A check: the schedule, the agent step, the message

- **The check** is the button `schedule.press` or `message.from` names (one button when both do), with no `confirm` and no `env`: nobody is there to confirm or to pick a row. **Check now** presses the same button through the same path (`PluginRunnerService.pressed` → `PluginButtonRunService`), so the two never differ.
- **Before each write** the run asks again whether the version it began on is still approved, switched on and unchanged. If not, it saves nothing and writes no message. An unapproved, changed or switched-off plugin starts no command, no agent step and no request to a server.
- **Schedule** (`PluginScheduleService`): weekdays and at most 6 times an hour apart, in the Mac's local time, only while Geniro runs. A tick a minute, at most two runs at once. Of the times missed today only the newest is made up; one of a day past never. A plugin with folders runs once for each project in them, one for every folder once, in the manager's folder. After 3 failures in a row it stops in that place until a check succeeds or the user switches it on again; a missing sign-in and a used-up limit wait for the user and are no failure. A run cut off by a restart is a failure. It never runs on a stand (`GENIRO_STAND`).
- Main reads `GET /v1/plugins/schedules/waiting` every tick and holds the daemon alive while it says so; an unread answer keeps the hold.
- **Agent step** (`PluginStepsService`, `AgentAdapter.runStep`): Geniro starts the CLI itself, with no thread, no saved session, no hook and none of the user's settings, under the account the step names.
  - Only the tools the step names, and only those the server marks read-only or the user ticked. A tool the server marks as changing data is refused at `save_plugin`, at the look and at the run, whatever the user's own settings allow. A server that changed a tool's mark since stops the step before the model is asked.
  - Every other tool of those servers is refused by name, and a CLI whose first line offers the model any tool the step does not name is ended (`other_tools`): a server's new tool is never usable unseen.
  - A server is one of the CLI's own or, as `geniro:<name>`, one of Geniro's registry, which reaches it over the gateway under a token of that step alone. The plugin itself never sees a token, an address or the launch token.
  - Its answer must match the step's JSON schema; what the tools returned is kept nowhere. The next command reads the answers from the file `GENIRO_PLUGIN_RESULT`, each `{data}` or `{error}`; with no step answered the command does not run.
  - The look (`look`) starts the CLI, reads the servers' lists and closes it: no model is asked and no tool called.
  - Spend is filed as `SideSpend` `plugin` (`daemon-stats.md`).
- **Message** (`PluginMessagesService`, `PluginItemsService`): what the check printed becomes numbered items in the manager's chat. No new or open item, no message. An answered item comes back only with a new `mark`; a new message closes the one before it in the same place; at most 6 a day per place.
  - **An item's words never reach a model.** The transcript row holds only ids, and the items are read by the renderer from `GET /v1/plugin-messages/:id`. The manager is told a message's handle, its plugin's name and how many items it has; `plugin_item` answers it with numbers and codes. They are in no search index, no export, no `read_command_center` answer, no event and no notification.
  - A button on an item takes its values from the stored row it was printed with, never from the client. Presses of several items wait for each other instead of being refused.
  - Start always asks the user, with the exact task and the project: on the item, or on a card when the manager asked for it. The thread is started as the user's own.
  - A state the user must end (a sign-in, a limit, a stopped schedule) is told once in the manager's chat, until it changes.
  - An item's link opens in the system browser, never in a chat's own pane, whose pages the manager may read.

## What a plugin keeps

- A button's command and its agent steps read the values from `GENIRO_PLUGIN_DATA` and add to them by lines in `GENIRO_PLUGIN_SAVE` (`utils/plugin-saved-records.ts`): saved in one transaction after the command ended well, or not at all. The data command only reads.
- Values belong to one life of the plugin (`plugin_installs`) and to a project, or to none for a plugin set to every folder. A plugin never reads another's. One saved later under the slug of a removed plugin begins a new life, with nothing.
- Deleting a plugin keeps them unless the user ticks the box; Settings → Storage lists what is kept, a removed plugin's too, and deletes it on a press.

## `save_plugin` and `read_plugin`

- Offered to a chat and to a team's lead in its own conversation. Every valid call parks a card in every approval mode; only Approve writes. A refusal answers `INVALID_ARGS` and parks nothing. Cards, updates and deferral follow the project-instructions card.
- A new plugin named like one that already shows in its folders is refused with that one's slug, and a view with `Image`, `Video` or `AudioPlayer` is refused.
- A new plugin with no `folders` gets the chat's own folder, or the repository when that folder is a worktree (a card's worktree goes with the card), never everywhere; a chat with no folder must name them. An update keeps what the call leaves out, quotes the hash it was read at (`base`), and never brings back a place the user switched off. The preview comes from `sample`; the daemon never runs an unapproved command to make one.
- A plugin with a page, a schedule, a message or an agent step is passed as `dir`, a folder read once at the call. The card shows when it runs by itself, what it writes and every tool of its steps; a tool the server does not mark waits for the user's tick, and Approve with it. An agent changes an existing plugin on the copy `read_plugin` gives it in a temporary folder; the live folder is never handed out.
- `v1/plugins` imports `v1/agents`, never the reverse: the store writer reaches the agent side through a seam.
- `sample` is the value the command prints; one that is a script reader's whole answer (`sh.run`, `fs.read`) or JSON text is refused, since the card would preview an empty page. A claude chat also has a skill for claude's own mods: the preamble says the two never overlap, measured on Haiku.
- The tool's text says to change plugins only through it and to set `confirm: true` on every button that deploys, deletes or writes. An agent deletes one only through `delete_plugin`'s card.

## Renderer

- A block draws only through `SurfaceBody` over `plugin-surface.ts`; a link opens only when its resolved URL is http(s). A block shows no stored media, so a picture, video or sound is drawn as a line saying so, and a template draws only its first rows (`rowLimit`), a list's or an object's alike. The data itself is never cut: a binding or a button may point past them.
- The folders dialog saves over the file as it stands only while its folders are the ones the user edited from. Folders changed elsewhere, compared as sets since a file may name one twice, hold Save until the user picks a list, also in a dialog nobody edited. The notice stands in the footer's free end and the new list opens on a press, so nothing under the pointer moves.
- A file that no longer reads keeps its block, drawn from its approved copy; one never approved has no block, only its Settings row. The Enable switch shows `enabled` alone, never the approval, so any block still on screen can be switched off while its `plugin.yaml` reads.
- A plugin runs its data command when a place showing it comes on screen and on its timer (its check also on its schedule, without a screen), only while it is approved, the window is visible and the daemon is in reach (back in reach, it runs at once): in the tab while its section and the inspector are open, whichever tab is shown (closed, the inspector stays mounted but hidden over plugins with a page, so typed text stays, and runs nothing); in the strip while its thread is open, the inspector closed too; for all projects while the manager's chat is on show, at most four requests at once from one client over all projects together (`plugin-queue.ts`). One owner of the timer per plugin and thread, or plugin and project (`use-plugin-runs.ts`).
- While an open page is on screen its blocks are read again every 30 s: a hand edit raises no event, and the page must lose its network.
- The strip, in a chat and at the manager, is drawn by Geniro from the approved `summary`, never by the author's page. At the manager its parts are projects; their order is taken when the chat comes on show and never changes while it is (`part-order.ts`). In the tab a new order is CSS `order` alone: a frame moved in the DOM reloads and loses what was typed.
- A project has one colour at the manager (line, tab, cards, Inbox): its chat group's (`project-colors.ts`, user decision 2026-12-27): the group the project names, else the one that files its folder, or one of the palette when it has neither.
- Two projects can hold one plugin, so whatever a screen keeps of a plugin (fold, frame, press, Open large) goes by `PluginRuns.keyOf`, never by its slug alone.
- A saved edit or a changed file opens `PluginReviewDialog` before anything runs; last data stays drawn dimmed.
- The editor and the review a block opens are held by the page (`plugin-dialogs.tsx`), not the block, which goes with its panel, its list or its plugin. The editor reads its file once per opening: a new `api` after a daemon restart must not replace typed text.
- A refusal for the file's state (`PLUGIN_NOT_APPROVED`, `PLUGIN_DISABLED`, …) reads the blocks again, since an edit made by hand raises no event. A refusal shown on a block goes once that block's state or hash moves.
- How the buttons went is one row under them, whose place is kept while it is empty; the rest opens over the page (`plugin-press-status.tsx`), so a press never moves the block below. On a phone its 40px press is the row itself, never a box reaching over the button above. Its words are neutral and only the glyph takes the state's colour, which does not read at 4.5:1 on the panel.
- The review names and shows one version: the file as last read, never the name it was opened with. A failed Approve is told in the hint's place, held at the taller text, and the file scrolls in a box of one height, whatever its length, so its buttons do not move.
