---
description: Chats page — the composer's chips and model control, fast actions, run configurations, the session picker and config profiles
paths:
  - "apps/ui/src/renderer/chats/directory-select*"
  - "apps/ui/src/renderer/chats/folder-select*"
  - "apps/ui/src/renderer/chats/choice-model-settings*"
  - "apps/ui/src/renderer/chats/custom-model-field*"
  - "apps/ui/src/renderer/chats/target-select*"
  - "apps/ui/src/renderer/chats/target-list*"
  - "apps/ui/src/renderer/chats/target-preview*"
  - "apps/ui/src/renderer/chats/who-chip*"
  - "apps/ui/src/renderer/chats/hover-preview*"
  - "apps/ui/src/renderer/chats/composer-panel*"
  - "apps/ui/src/renderer/chats/branch-select*"
  - "apps/ui/src/renderer/chats/model-*"
  - "apps/ui/src/renderer/chats/auto-compact*"
  - "apps/ui/src/renderer/chats/approval-mode-select*"
  - "apps/ui/src/renderer/chats/composer-values*"
  - "apps/ui/src/renderer/chats/composer-add-button*"
  - "apps/ui/src/renderer/chats/saved-setups*"
  - "apps/ui/src/renderer/chats/where-pill*"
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
  - "apps/ui/src/renderer/chats/screen/use-thread-chips*"
  - "apps/ui/src/renderer/chats/screen/use-composer-folder*"
  - "apps/ui/src/renderer/chats/screen/use-new-chat-*"
  - "apps/ui/src/renderer/chats/screen/use-run-settings*"
  - "apps/ui/src/renderer/remote/on-your-mac*"
  - "apps/ui/src/renderer/rewrite-setting*"
  - "apps/ui/src/renderer/chats/use-remembered-picks*"
---
# Chats — composer chips, fast actions, run configurations and sessions

## Chips and the model control

- The model and its axes are one two-level control (`chats/model-settings-select.tsx`), never a row of separate chips. Surfaces outside the composer reach it through `ChoiceModelSettings`.
- Who runs is one list everywhere (`target-select`, `target-list.tsx`).
- `BranchSelect` switches the checkout; `BranchValueSelect` only records a name.
- Context windows and model parameters come from the CLI per (CLI, model), never from a table here. Choosing a model clears both everywhere they are stored. Edit a parameter with `withModelParameter`; an inline spread writes `{id: undefined}`.
- The auto-compact bounds in `shared/contracts.ts` are a twin of the daemon's.

## What only the Mac can do

- A control that opens one of the Mac's own dialogs, or switches the branch of the user's folder, is greyed on a paired phone, never left live, through `remote/on-your-mac` (`macDialogRow()`, `BROWSE_ON_YOUR_MAC`, `ON_YOUR_MAC`). A field whose write the gateway refuses (`REMOTE_REFUSED_SETTINGS_KEYS`) is read-only. Reuse these, never a copy.

## Fast actions (`Settings.fastActions`)

- A saved prompt (`Settings.fastActions`) stands under + in the message box, in a new chat and an open one alike. No row of buttons under the box (user decision).
- A saved prompt is a name and a description, nothing else. Never add run setup to an action.

## Saved setups (`Settings.runConfigs`, `RunConfig` in code)

- An edit rewrites the list as settings.json holds it at that moment (`rewriteSetting`), never a screen's copy: that erases what another device saved.
- Never fold saved setups together with fast actions: doing so once deleted users' saved configurations.
- A saved setup with no project is never deleted for it: it is bound to its folder's project by the daemon's rule, else listed under the projects list (`UnboundRunConfigs`).
- The per-CLI choices are edited one entry at a time through `useRememberedPicks`, a clearing included, so another device's entries stay.
- `chats/composer-values.ts` reads foreign settings strings: import it, never restate it.

## Session picker and config profiles

- The session picker has no client-side and no folder-scope filter.
