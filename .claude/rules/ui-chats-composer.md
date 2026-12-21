---
description: Chats page — the composer's chips and model control, fast actions, run configurations, the session picker and config profiles
paths:
  - "apps/ui/src/renderer/chats/directory-select*"
  - "apps/ui/src/renderer/chats/folder-select*"
  - "apps/ui/src/renderer/chats/choice-model-settings*"
  - "apps/ui/src/renderer/chats/custom-model-field*"
  - "apps/ui/src/renderer/chats/target-select*"
  - "apps/ui/src/renderer/chats/branch-select*"
  - "apps/ui/src/renderer/chats/model-*"
  - "apps/ui/src/renderer/chats/auto-compact*"
  - "apps/ui/src/renderer/chats/approval-mode-select*"
  - "apps/ui/src/renderer/chats/composer-values*"
  - "apps/ui/src/renderer/chats/fast-action-bar*"
  - "apps/ui/src/renderer/chats/run-config*"
  - "apps/ui/src/renderer/chats/new-chat-button*"
  - "apps/ui/src/renderer/chats/session-*"
  - "apps/ui/src/renderer/chats/run-group*"
  - "apps/ui/src/renderer/chats/run-profile*"
  - "apps/ui/src/renderer/settings/fast-actions*"
  - "apps/ui/src/renderer/settings/config-profiles*"
  - "apps/ui/src/renderer/projects/project-run-configs*"
  - "apps/ui/src/renderer/projects/unbound-run-configs*"
  - "apps/ui/src/renderer/projects/use-bind-run-configs*"
---

# Chats — composer chips, fast actions, run configurations and sessions

**Composer and chips:**

- `directory-select` is the one directory chip. Its browse row opens the Mac's dialog, so on a paired phone it stays in the list greyed (`directoryMenuGroups`, which reads `isRemoteRuntime()`) and a menu that draws hints says "On your Mac" beside it (the where pill's). `Select`'s phone sheet (`BottomSheetOptions`) draws each row's `hint` at its right in the muted ink and dims only a greyed row's label, so Settings → Plugins' folder row and a project run configuration's say "On your Mac" there too; a change to that sheet is checked on every `Select` that carries a hint. Every other control that opens one of the Mac's own dialogs is greyed on a phone the same way and never left live, through `remote/on-your-mac`: a menu row spreads `macDialogRow()` (the model settings' Profile → Choose config directory…, in the desktop menu and the phone sheet alike); a Browse or Choose button beside a path field is `disabled` with `BROWSE_ON_YOUR_MAC` under the field (New project, whose typed folder a phone does save) or carries `ON_YOUR_MAC` as the button's `caption` (a group's auto-file folder, the analysis dialog's Choose a folder…, Add configuration, Teams' Import), which a disabled button leaves at full strength while its label and icon dim; a path that only a dialog could change is text, not a button (a configuration row's directory), and the task Folder row's press shows the whole path instead of the dialog. A field the gateway refuses a phone's write to (`REMOTE_REFUSED_SETTINGS_KEYS`: an agent's binary path, `cliPaths`) is read-only there (`pathLocked`, "Change this on your Mac."), never offered as typed. A new control of this kind reuses these rather than a copy. The phone picks among the recents. A new chat or run with no folder (`Chats`' `ensureFolder`) asks for the dialog and, when a phone's call is refused (`RemoteChannelDeniedError`), says `folderNeededSentence` (the recents, or the Mac alone when there are none) without a Retry, on a strip that choosing any folder takes away (`FOLDER_NEEDED_SOURCE`), a folder arriving through a settings write too: the new chat's folder and recents follow every settings write (`Chats`' `readFolderSettings` over `onSettingsChanged`, the Mac's picker, another window or a paired phone), and a read that began before a pick here, or lands while its write is in flight, is dropped, the read after the write taking its place; `failureCause` (and `describeDaemonError`, for a screen that shows the sentence alone) words that refusal anywhere else as "that can only be done on your Mac", never the channel's name.
- The model control's Profile row is absent (never disabled) when the CLI's `configDirs[]` row names a reason; an axis with an empty listing has no row.
- Every surface outside the composer reaches that control through `ChoiceModelSettings`; a team member or pool member passes `allowCustom` for a "Custom…" model id the CLI does not list.
- `target-select`: a CLI this machine cannot run is shown disabled, never hidden. The current target is never refused.
- `BranchSelect` switches the checkout. `BranchValueSelect` only records a name.
- The composer's model and its axes are one control (`chats/model-settings-select.tsx`), with two levels. Do not go back to a row of separate chips.
- The model settings' first level lists every setting with its value, one order everywhere (`modelSettingsMenuGroups`, `modelSettingsSections` for a panel): Model, Effort, Approval and Profile, then the rest under Advanced — never behind a level of its own.
- A pick in the model settings (that control, and the who-answers chip's settings pane) leaves the panel and its open level up, so several settings change in one visit (`Menu`'s `stayOpenOnPick`, `PanelSubmenu.stayOpen`); an action row, an agent or team pick, Escape, an outside press and the trigger close it. On a phone the sheet stays up and the pick returns to the level above, which shows the new value; Done, Back, Escape and the scrim close it. Every first-level row opens a second level, and `Select`'s phone sheet lists only rows that commit a value, so on a phone `ModelSettingsSelect` opens through `ComposerPanel`'s drill-down sheet (as `WhoChip` does); never through `Select` there.
- On a phone the who-answers sheet starts with the settings: one Agent (or Team) row naming the current one opens the search, the agents and the teams as a level of its own (`PanelItem.level`), which a pick leaves for the list; every setting and its value stands under it. The desktop keeps the two panes.
- Axes show one loading row while listings load, in Effort's slot.
- Context windows and model parameters come from the CLI per (CLI, model), never from a table here. Choosing a model clears the window and the parameters everywhere they are stored (`ChoiceModelSettings`).
- Use `withModelParameter` for parameter edits. An inline spread writes `{id: undefined}`.
- Auto-compact bounds are twinned in `shared/contracts.ts`. `Settings.lastAutoCompactPercent` is one value, not one per CLI.
- Approval modes come from `GET /v1/capabilities` `approvals[]`, never from an allowlist of agent names. `requiresPass` and `withheld` modes are hidden. The current value is always kept.
- A mid-turn mode change refused with 409 `RUN_BUSY` shows `daemonErrorDetail`.

**Fast actions** (`chats/fast-action-bar.tsx`, `settings/fast-actions.tsx`, `Settings.fastActions`):

- An action is a name and a description, nothing else. A press appends the description to the message box. It sends nothing and touches no chip. Never add run setup to an action.
- `persistFastActions` calls `window.geniro.updateSettings` directly, not the screen's `persist`, which swallows the rejection the rollback needs.
- The editor refuses locally whatever `settingsPatchSchema` would refuse. That boundary throws on the whole patch.
- The new-chat screen at desktop width is not laid out until `Chats`' first `getSettings` read settles (`settingsRead`; a rejected read lifts the hold too). Its column is centred with the fast actions and saved configurations inside it, so drawn earlier it puts the composer 50–90 px low and then moves it. The phone layout is never held: its composer is docked.

**Run configurations** (`chats/run-config.ts`, `new-chat-button.tsx`, `run-config-picker.tsx`, `projects/project-run-configs.tsx`, `Settings.runConfigs`):

- Named new-chat setups. Applying one seeds the new-chat screen and switches the branch. It sends nothing.
- Never fold run configurations and fast actions together. Doing so once deleted users' saved configurations.
- Every configuration belongs to a project (`RunConfig.projectId`), and is kept on that project's page; Settings has no pane for them. One component (`RunConfigPicker`) and one key serve the project page (inline, scoped to the project, `onReorder` laid back into the whole list by `withSubsetOrder`) and the `+` menu's "New configuration…" dialog. `onApply` separates them. The `+` menu groups them by project (`groupRunConfigsByProject`, unbound last as "No project"); its "Manage configurations…" opens the composer's project, else the Projects gallery.
- The editor refuses a draft whose project is unset or no longer listed (`runConfigRefusal`); picking a project fills an empty folder with the project's.
- A configuration with no project (saved before they belonged to projects, or whose project was deleted — a delete keeps them and clears the id) is never deleted for it: the Projects screen binds one with no id to its folder's project by the daemon's rule (`useBindRunConfigsByFolder` over `GET /v1/projects/of-folder`, once per configuration per mount), and lists the rest under the gallery (`UnboundRunConfigs`) to move into a project or delete. Older builds drop a configuration carrying `projectId` (strict `runConfigSchema`).
- A team target writes none of the per-CLI choices. A `null` through those setters deletes the remembered entry.
- A branch refusal is a partial success: amber, through `composerNotice`, with no worktree redirect.
- `chats/composer-values.ts` reads foreign settings strings. Import it, never restate it.

**Session picker and config profiles:**

- The session picker searches every profile on the daemon. The fan-out is in the renderer, because profiles live in `settings.json`.
- The profile is carried on the row, and `resumeSession` takes it from the row.
- `partialReason` names unreadable profiles and a hit `SESSION_LIST_LIMIT`. There is no client-side filter. Do not reintroduce a folder-scope filter.
- The picker's agent is its own. `sessionProfiles` collapses to the default profile for a CLI with no config directory.
- A `ConfigProfile` is `{ id, name, agent, dir, color }`, and the directory is its identity. Two entries may not name one directory.
- A profile is offered to its own CLI only.
- The palette union is spelled in `shared/contracts.ts` (not derived from `RunGroupColor`). `GROUP_DOT_CLASS` stays an exhaustive `Record`.
