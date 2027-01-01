---
description: Custom plugins — the folder and its page, approval by exact copy, where a plugin shows, the command runner, buttons, save_plugin and read_plugin
paths:
  - "apps/daemon/src/v1/plugins/**"
  - "apps/daemon/src/v1/mcp/tools/save-plugin/**"
  - "apps/daemon/src/v1/mcp/tools/read-plugin/**"
  - "apps/daemon/src/v1/agents/**/plugin-proposal*"
  - "apps/daemon/src/v1/agents/**/host-plugin*"
  - "apps/ui/src/main/plugin-site-admission*"
  - "apps/ui/src/renderer/chats/plugin-page-*"
  - "apps/ui/src/renderer/chats/plugin-proposal-card*"
  - "apps/daemon/src/v1/agents/utils/managed-command*"
  - "apps/daemon/src/v1/agents/utils/child-env*"
---

# Plugins

A Geniro plugin is a folder with one shell command and a view or a page of its JSON result. It may also run a button of its own on a schedule, read MCP servers through an agent step, keep values between runs and write to the manager's chat (user decision). What runs by itself and what a plugin keeps: `plugins-checks.md`. The renderer: `ui-plugins.md`. A plugin's page runs only in a closed frame, never in the app window (user decision). Limits: `network-constraints.md` items 9 (the command), 10 (an agent step) and 11 (the page's network).

## The folder

- The plugin's folder is never kept in SQLite or settings.json.
- In the app only `plugin.yaml` is edited (user decision).
- `command` is one line with no control, invisible or bidi character.

## Approval

- Nothing of a plugin runs unless its folder equals the copy the user approved, and what runs comes from that copy, never from the live folder.
- The snapshot an approval takes of the servers' tool marks holds for the exact steps it was taken for; without it no step runs.
- A write the user makes by a press goes folder first, approved copy next, `current` last, each atomically: a crash leaves the old version or the new one, never a mix.
- The user's own edit writes `plugin.yaml` only, never the approved copy (user decision).
- No file watcher: hand edits are found by comparing on every read.
- Reads and writes of one slug go through one queue (`PluginStoreService.serialized`): a read in the middle of Geniro's own write would call the plugin `changed`, shut its page and reload it.

## The page

- `renderer/chats/plugin-page-frame.tsx` and `utils/plugin-page-script.ts` are twin parsers of the page's messages: change them together.
- A page's script that imports a neighbouring file is refused, not bundled in (user decision).
- The page's frame is keyed by the page's id: a reused window leaves every button dead.
- A page is framed at the block's own width with nothing round it, the width its author is told. So the page's focus ring is drawn inside each control.

## Running

- A plugin's command and its buttons run with `endGroupOnExit`, so nothing they start outlives them, and without the run-tag env: they are not the run's work.
- A plugin's stderr and errors pass `redactSecrets`.

## Buttons

- Commands and buttons come only from the approved file, never from command output; the data reaches a button only as env values the daemon reads from its own cached result, never from the client, except the text typed on a plugin's page. Env names match `PLUGIN_ENV_NAME_RE` only: `buildChildEnv` merges extra keys last, so any other name would let the data pick what runs.
- Asking before a button runs is the renderer's alone: the daemon runs a press it is sent.
- The plugin routes carry no `DesktopOnlyGuard` (user decisions), but for the saved values (`/v1/plugin-data`). A plugin runs in two places (user decision): in the chats of its folders, in the thread's folder; and for a project, once, in the project's own folder and never in a thread's worktree. The plugins of all projects stand in the manager's chat, in its line above the composer and its Details, grouped by project (user decision), and run only while that chat is on show.

## `save_plugin` and `read_plugin`

- Offered to a chat and to a team's lead in its own conversation.
- The preview of a proposal comes from its `sample`; the daemon never runs an unapproved command to make one.
- `v1/plugins` imports `v1/agents`, never the reverse: the store writer reaches the agent side through a seam.
- A claude chat also has a skill for claude's own mods: the preamble must say the two never overlap, measured on Haiku.
- The tool's text says to change plugins only through it and to set `confirm: true` on every button that deploys, deletes or writes. An agent deletes one only through `delete_plugin`'s card.
