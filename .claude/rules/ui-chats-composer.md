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
---
# Chats — composer chips, fast actions, run configurations and sessions

## Chips and the model control

- The model and its axes are one two-level control (`chats/model-settings-select.tsx`), never a row of separate chips. Its first level lists every setting in one order everywhere (`modelSettingsMenuGroups`); surfaces outside the composer reach it through `ChoiceModelSettings`.
- A pick leaves the panel open, so several settings change in one visit. On a phone it opens through `ComposerPanel`'s drill-down sheet, never `Select`, whose sheet lists only rows that commit a value.
- **Runs on** (a place) stands after the account, only where the CLI's vendor has a cloud that can take a chat now. In a cloud the axes it does not take (thinking, window, auto-compact, parameters, permissions) are gone from the menu, the model list is the cloud's own, and changing the place clears the model. The chip names a place that is not this Mac. In an open chat the row is read-only. What stays on the Mac is one line under the box, and a start that would be refused says why there (`cloudSourceWords`).
- The Profile row is absent, never disabled, when the CLI's `configDirs[]` row names a reason; an axis with an empty listing has no row.
- Who runs is one list everywhere (`target-select`, `target-list.tsx`): the project's own worker on top, saved agents, teams, then CLIs; inside a project the library is cut to what it offers (`target-options.ts`). A saved agent's model and approvals picked in a chat are for that chat only and never written into the CLI's remembered choices.
- `target-select` shows a CLI this machine cannot run disabled, never hidden, and never refuses the current target.
- That list shows five agents and five teams, the chosen one among them, then Show all; a search looks through all of them.
- The details beside it follow the row under the pointer. A mouse on its way to them changes nothing, whatever rows it crosses; one that stops or turns away switches. A hover redraws the details alone, never the list, the chip or the page.
- `BranchSelect` switches the checkout; `BranchValueSelect` only records a name.
- Context windows and model parameters come from the CLI per (CLI, model), never from a table here. Choosing a model clears both everywhere they are stored. Edit a parameter with `withModelParameter`; an inline spread writes `{id: undefined}`.
- Auto-compact bounds are twinned in `shared/contracts.ts`.
- Approval modes come from `GET /v1/capabilities` `approvals[]`, never an allowlist of agent names. `requiresPass` and `withheld` modes are hidden; the current value is always kept.

## What only the Mac can do

- A control that opens one of the Mac's own dialogs, or switches the branch of the user's folder, is greyed on a paired phone, never left live, through `remote/on-your-mac` (`macDialogRow()`, `BROWSE_ON_YOUR_MAC`, `ON_YOUR_MAC`); a path only a dialog could change is text there. A field whose write the gateway refuses (`REMOTE_REFUSED_SETTINGS_KEYS`) is read-only. Reuse these, never a copy.
- A refusal reads "that can only be done on your Mac" (`failureCause`, `describeDaemonError`), never the channel's name.
- The new chat's folder, recents and saved configurations follow every settings write; a read that began before a pick here, or lands while its write is in flight, is dropped.

## The box in an open chat

- It is the new chat's box: + at the left, the model and the context ring at the right. On a phone the empty box is one line without the model, which + then offers as Model and permissions; typing brings it back (`composer-model-slot.tsx`).

## Who a new chat starts with

- In a project: its worker, applied once per folder, New chat or project picked by hand, never over a pick, an applied configuration or an opened unsent message, and never written as the last target. Outside every project: the last pick, a project's own version remembered as its base and one without a base not at all (`rememberedTarget`).

## The new chat's branch

- A git answer belongs to the folder it was asked about (`use-git-info.ts`): one that lands after a folder change is dropped with its offers.
- Send waits for a branch change under way in its folder (`trackBranchMove`); a refused one keeps the message in its box, under the strip that says why.
- A chat takes a while to create: it opens only while the user stays on the new chat it was sent from, else it is only listed. Leaving that page (another thread, another section, a phone's list) or pressing New chat on it begins another: at that moment the message on its way moves, with its pending mark and its attempt, to a box of its own (`leaveNewChat`), so no late answer touches the next draft. Never tell the two apart by comparing texts. Turning the page to another folder, project, agent, team or branch under a message on its way begins another too.
- A message that was not taken belongs to the place it was written for (`NewChatPlace`: folder, project, agent or team with its settings, branch) and never enters a box by itself. It stays in the new-chat box only while the user is on that same chat; after that it is a row above the page (`UnsentMessages`) whose Open restores the place first and the text second, setting aside what the box holds, and whose Delete is the only thing that drops it. A folder picked on another device moves it to a row as well. The rows are kept with the drafts over a reload (`keepApart` in `composer-draft-store.ts`), and a start still out at that moment reads as may not have been sent. The project chosen by hand or by a saved configuration for the unsent new chat is kept with them, and returns after a reload only while the new chat's folder is still the one it was kept with. The first New chat after a reload keeps it, typed into or not (a phone lands on the list and returns by that press); a later one resets it to the folder's own.
- A deleted team or project is never replaced under a message, sent before or not (`recipientGone`): the box keeps the old target and its name, and Send waits under a strip that says so until the user picks who answers, or a project or folder. Only an empty box falls back to the default agent and the folder's own project.
- The branch pill is read again after every attempt to switch, refused ones included. A refused message keeps the branch it was written for until the user picks another.
- Pressing New chat reads the branch again, on the new-chat page too.

## Fast actions (`Settings.fastActions`)

- On screen: Saved prompts, under + in the message box (`composer-add-button.tsx`) with files, the agent's skills and Set goals, in a new chat and an open one alike. No row of buttons under the box (user decision 2026-12-27).
- A name and a description, nothing else. A press appends the description to the message box: it sends nothing and touches no chip. Never add run setup to an action.
- The editor refuses locally whatever `settingsPatchSchema` would, because that boundary throws on the whole patch.
- The desktop new-chat screen is laid out only once `Chats`' first `getSettings` settles, so the centred composer does not jump.

## Saved setups (`Settings.runConfigs`, `RunConfig` in code)

- On screen in Chats: Saved setups. Under the new chat's box stand at most three and a way to all (`saved-setups.tsx`); a phone lists them over its docked box, each with its model or who works, and has all of them in the list's button too. The place and who works stand there as two pills over the box; the branch is in the place's sheet.
- An edit rewrites the list as settings.json holds it at that moment (`rewriteSetting`), never a screen's copy: that erases what another device saved. Its order is the order of every menu that lists it, moved by dragging or by **Move up** and **Move down**.
- Named new-chat setups: applying one seeds the new-chat screen, switches the branch and, when it carries a default prompt, puts it into an empty message box; it sends nothing. Never fold them together with fast actions: doing so once deleted users' saved configurations.
- A box holding the person's own text keeps it and offers `Use the prompt of <name>`. A prompt put in and left untouched is replaced by another configuration's and cleared by New chat, across a reload (`inserted` in `composer-draft-store.ts`).
- A configuration's target is a CLI, a team, a saved agent or `project` (the project's worker, whatever it is then). Only a bare CLI carries per-CLI choices; a saved agent carries at most a model and approvals for the one chat.
- Every configuration belongs to a project and is kept on its page, through the one `RunConfigPicker`. The editor refuses a draft with no listed project (`runConfigRefusal`).
- One with no project is never deleted for it: it is bound to its folder's project by the daemon's rule, else listed under the projects list (`UnboundRunConfigs`). Deleting a project keeps its configurations and clears the id.
- The per-CLI choices are edited one entry at a time through `useRememberedPicks`, on screen and in settings.json alike, a clearing included: a read that began before an edit has it applied again, and another device's entries stay.
- A team, agent or `project` target writes none of the per-CLI choices: a `null` through those setters deletes the remembered entry.
- A branch refusal is a partial success: amber, through `composerNotice`, with no worktree redirect.
- `chats/composer-values.ts` reads foreign settings strings; import it, never restate it.

## Session picker and config profiles

- The picker searches every profile, fanned out in the renderer because profiles live in `settings.json`; `resumeSession` takes the profile from the row. `partialReason` names unreadable profiles and a hit `SESSION_LIST_LIMIT`. No client-side or folder-scope filter.
- A `ConfigProfile`'s directory is its identity: two entries may not name one. It is offered to its own CLI only.
- The palette union is spelled in `shared/contracts.ts`, not derived from `RunGroupColor`; `GROUP_DOT_CLASS` stays an exhaustive `Record`.
