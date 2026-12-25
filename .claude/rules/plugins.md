---
description: Custom plugins — the plugin file, approval by exact copy, the folder rule, the command runner, buttons, save_plugin and the chat block
paths:
  - "apps/daemon/src/v1/plugins/**"
  - "apps/daemon/src/v1/mcp/tools/save-plugin/**"
  - "apps/daemon/src/v1/agents/**/plugin-proposal*"
  - "apps/daemon/src/v1/agents/**/host-plugin*"
  - "apps/ui/src/renderer/chats/plugin-*"
  - "apps/ui/src/renderer/settings/plugins-*"
---
# Plugins

A Geniro Plugin is a block in the chat's right panel: one shell command and a view of its JSON result. No plugin code runs in the renderer. Limits of the command call: `network-constraints.md` item 9.

## The file

- `<userData>/plugins/<slug>.plugin.yaml` (slug `^[a-z0-9][a-z0-9-_]*$`), newest 20 backups per slug in `.backups/`. Never SQLite, never settings.json. Fields and bounds: the schema in `v1/plugins`.
- `command` is one line with no control, invisible or bidi character.
- The view is validated as an A2UI surface plus plugin rules: a Button names a declared button, its functionCall is only `openUrl`, input components and Modal are refused. Every refusal names a pointer and a reason.
- A write keeps the user's comments.

## Approval

- A plugin is `approved` only when its text equals `.approved/<slug>.plugin.yaml`; otherwise `unapproved` or `changed`, and nothing of it runs. A run reads the file once and runs the command parsed from the same text it compared.
- A write the user makes by a press goes file first, approved copy last, each atomically: a crash never leaves it approved by accident.
- The user's own edit (`PUT …/file`) writes the file only, never the approved copy (user decision), never creates one, and refuses a moved hash (`PLUGIN_CHANGED`). Approve refuses one too.
- No file watcher: hand edits are found by comparing on every read.

## Folders

- A run matches when its folder or its root (a worktree's main repository, a card's folder) lies inside one of the plugin's folders, compared by real path, case-insensitively. Empty `folders` = everywhere; a run with no folder gets no blocks. Otherwise `PLUGIN_FOLDER_MISMATCH`.

## Running

- `["/bin/sh", "-c", command]` through `runManagedCommand` with `endGroupOnExit` (buttons too: nothing a command started outlives it), label `plugin:<slug>`, no run-tag env: a plugin's command is not the run's work.
- Single flight per (slug, folder); the last result is in memory only.
- `force` (↻, Try again) always runs. Otherwise the cached result answers while younger than `refresh_minutes`, counted from when its run STARTED.
- A button's end outdates the run in flight and the cached result: whatever is asked afterwards starts its command after the press, or the block shows what the button just changed as unchanged. Such a request waits out one outdated run at most, whatever is pressed meanwhile, so two longest commands bound its answer; the gateway's and the renderer's deadlines (`pluginRunMs`, `PLUGIN_RUN_TIMEOUT_MS`) stand above that.
- A block carries its file's hash. A client that sees an approved block on a new hash drops the old command's data and runs again; an unapproved one keeps its last data on show.
- stdout must be JSON; a failed run is a result with its `error`, never a thrown error. stderr and errors pass `redactSecrets` and are cut.
- A failed result carries the data of the last run of the same file text that worked. The block draws it dimmed and inert, and a press over it is refused `PLUGIN_DATA_CHANGED`: no command runs on data that may be old.
- Checks at run and press, in order: folder, `PLUGIN_NOT_APPROVED`, `PLUGIN_DISABLED`.

## Buttons

- Commands and buttons come only from the approved file, never from command output; the data reaches a button only as env values, read by the daemon from its own cached result, never from the client. Env names match `^PLUGIN_[A-Z0-9_]{1,57}$` only: `buildChildEnv` merges extra keys last, so any other name would let the data pick what runs.
- `dataAt` is when the user read the data; a cache that moved on, or that an earlier text of the file produced, refuses `PLUGIN_DATA_CHANGED`. A value the data lacks refuses the press (`PLUGIN_NO_DATA`), never runs it with an empty variable; so does one over 1024 characters or with a NUL. One press at a time per (slug, button, folder).
- The daemon keeps each button's latest press per (slug, button, folder), running or ended, in memory only; the blocks carry it and `plugins_changed` announces both moments. A client shows the outcome from there, so a lost answer, a closed panel or a thread switch never loses it, and a press whose answer was lost is never called failed.
- A Button inside a list template cannot say which row was pressed, so `save_plugin` refuses it and a press of one in a file written before that is refused `PLUGIN_ROW_BUTTON`; the block still draws. A link in a row is fine.
- `plugin-button:` counts as work; data runs do not. Confirmation is the renderer's: it shows the command and the values it takes, and presses with the `dataAt` it was asked over; the daemon runs a press it is sent.
- Routes carry no `DesktopOnlyGuard` (user decisions); only Show file in Finder is desktop only. There is no run outside a chat (user decision 2026-12-01).

## `save_plugin`

- Offered to a chat and to a team's lead in its own conversation. Every valid call parks a card in every approval mode; only Approve writes. A refusal answers `INVALID_ARGS` and parks nothing. Cards, updates and deferral follow the project-instructions card.
- A new plugin named like one that already shows in its folders is refused with that one's slug, and a view with `Image`, `Video` or `AudioPlayer` is refused: an agent cannot read a plugin file back, so a second block is what it makes when it wants to change one.
- A new plugin with no `folders` gets the chat's own folder, or the repository when that folder is a worktree (a card's worktree goes with the card), never everywhere; a chat with no folder must name them. An update keeps what the call leaves out and quotes the hash it was read at. The preview comes from `sample`; the daemon never runs an unapproved command to make one.
- `v1/plugins` imports `v1/agents`, never the reverse: the store writer reaches the agent side through a seam.
- The tool's text says to change plugins only through it and to set `confirm: true` on every button that deploys, deletes or writes. An agent deletes one only through `delete_plugin`'s card.

## Renderer

- A block draws only through `SurfaceBody` over `plugin-surface.ts`; a link opens only when its resolved URL is http(s). A block shows no stored media, so a picture, video or sound is drawn as a line saying so, and a template draws only its first rows (`rowLimit`), a list's or an object's alike. The data itself is never cut: a binding or a button may point past them.
- The folders dialog saves over the file as it stands only while its folders are the ones the user edited from. Folders changed elsewhere, compared as sets since a file may name one twice, hold Save until the user picks a list, also in a dialog nobody edited. The notice stands in the footer's free end and the new list opens on a press, so nothing under the pointer moves.
- A file that no longer reads keeps its block, drawn from its approved copy; one never approved has no block, only its Settings row.
- A block runs its command when it opens and on its timer, only while it is approved, its section and the inspector are open, the chats screen is on show and the window is visible, whichever inspector tab is shown.
- A saved edit or a changed file opens `PluginReviewDialog` before anything runs; last data stays drawn dimmed.
- The editor and the review a block opens are held by the page (`plugin-dialogs.tsx`), not the block, which goes with its panel, its list or its plugin. The editor reads its file once per opening: a new `api` after a daemon restart must not replace typed text.
- A refusal for the file's state (`PLUGIN_NOT_APPROVED`, `PLUGIN_DISABLED`, …) reads the blocks again, since an edit made by hand raises no event. A refusal shown on a block goes once that block's state or hash moves.
- How the buttons went is one row under them, whose place is kept while it is empty; the rest opens over the page (`plugin-press-status.tsx`), so a press never moves the block below. On a phone its 40px press is the row itself, never a box reaching over the button above. Its words are neutral and only the glyph takes the state's colour, which does not read at 4.5:1 on the panel.
- The review names and shows one version: the file as last read, never the name it was opened with. A failed Approve is told in the hint's place, held at the taller text, and the file scrolls in a box of one height, whatever its length, so its buttons do not move.