---
description: Teams page — the builder, versions, project overrides, the project chat, member sheets
paths:
  - "apps/ui/src/renderer/teams/**"
  - "apps/ui/src/renderer/components/instruction-*"
  - "apps/ui/src/renderer/components/member-*"
  - "apps/ui/src/renderer/components/avatar-*"
  - "apps/ui/src/renderer/projects/project-team-*"
  - "apps/ui/src/renderer/projects/project-detail*"
  - "apps/ui/src/renderer/projects/project-page-slots*"
  - "apps/ui/src/renderer/components/stage-graph*"
  - "apps/ui/src/renderer/chats/pool-slot-control*"
---
# Teams

## Page

- `Teams.tsx` holds the state (load, autosave, the followed builder chat, dialogs); `teams-library.tsx` and `team-page.tsx` draw it. Never a canvas.
- Every figure, mark and version diff is the daemon's; the heavy statistics read runs only while its tab or group is on view.
- Only the open team's page asks health with `probe=true`, which starts the user's stdio MCP servers; the library reads the cheap one. Only a red problem stops a run (`TEAM_NOT_READY`).
- The page lists distinct problems, not member findings (`team-problems.ts`).
- A member's face is `components/member-avatar.tsx`; pictures are read as `data:` URIs through `AvatarImageLoaderContext`, since the CSP allows no other source. Transcript identity reads the run's snapshot, never the library, and never shows the character.
- Import and Export open the Mac's own dialogs: greyed on a paired phone (`ui-chats-composer.md`).
- Library cards and member rows take activation from `NavListItem`, never a `div role="button"` with a nested button. Never pair `line-clamp-*` with a `display` utility.

## Editing a team

- Document edits are pure functions in `team-doc.ts`. Removing a member drops it from every block audience and stage, and hands the trigger to the first member left; the last member cannot be removed.
- `team-validate.ts`, `member-validate.ts` and `stage-validate.ts` are twins of the daemon's refusals. While one stands, autosave holds, because one refused field would stop every later save, and the header reads Not saved, never Saved. A warning never holds a save.
- Fields that reach argv, and a stage's text, refuse NUL only: the same schema reads saved YAML.
- The member sheet uses the composer's own chips, one scroll and no tabs (user decision). An unset model or effort is a real answer: there is no "adopt". Switching the CLI starts from that CLI's defaults and clears the MCP lists. Approval modes come from `approvals[]` without `plan`.
- The sheet's and the row's model chips name a profile only when it is not the CLI's default (`showProfile`): beside the model on one line, on a phone on a second line under it. The tooltip always names it.
- A member's MCP switches (`mcpDisabled`, `mcpRegistryDisabled`, `mcpAllowed`) are member fields and write nothing the CLI keeps. A project's own servers can be picked only on the project's page (user decision).
- Agent pools are capped at the twin `MAX_AGENT_POOL_EXTRA_MEMBERS`.
- Stages are edited in `stages-dialog.tsx`; `components/stage-graph.tsx` is the chat surfaces' only.

## What the builder must never lose (pinned in `Teams.spec.tsx`)

- Every save quotes the `hash` the team was loaded or saved at. `TEAM_CHANGED` holds autosave and offers Reload; nothing is written over a newer file.
- Autosave is paused while the builder chat's agent works. Before every turn there the `team:<slug>` guard waits for a running re-read, reads the team again, then writes the editor. The post-turn re-read compares against the last load or save, never against the editor.
- Leaving by any path, a chat card's Open team included, waits for `flush`; when it fails the page stays and asks before dropping the edits. A late answer for another team is dropped.
- Every save writes `normalizedTeam`, with an empty stage list ABSENT, never `[]`: a dropped field would be lost or loop autosave.
- `RunDto.awaiting` is three-state: absent asserts nothing, `null` clears.
- Change with chat opens the chooser when there are earlier chats and never touches them. Continuing one goes through its `reopen` route first, which briefs it on the team or project as it stands; a team's chat also drops an older project binding, so it edits the team, not an overlay. An answer that lands after the user left opens nothing.
- Restoring a version flushes autosave, quotes the loaded hash and re-opens the team from disk; it is held while the builder works or the copy is stale. The daemon keeps a backup.

## Project overrides (user decisions)

- They live on the project's page, never the team's; the team page only lists **Used by**.
- They write only the overlay, quoting its hash (`TEAM_OVERLAY_CHANGED` keeps the edits and offers Reload); `team-overlay-doc.ts` is a twin of the daemon's `applyTeamOverlay`. The pool and the MCP switches are overridden whole by their first change. Both resets ask first: **Restore team settings** puts back a member's settings, pool and MCP switches and keeps its extra instructions; **Undo all** drops every member change and `allMembers` and keeps the project's own blocks.
- Stages are the team's and take no project addendum. A project block reaches every run; an overlay block is the team's in this project only. The CLI-wide defaults of `allMembers` are set only by the project's chat and can only be undone here.
- What belongs to a project is marked by `ProjectTag` (dot and name), never a coloured edge.
- Before every turn in the project's chat the page writes what is typed and unsaved; while a turn works the overlay is not autosaved.

## A live run

- A member's settings can change for this run only (`chats/run-member-chip.tsx`): each pick applies at once, from the member's next turn, and never touches the saved team. The daemon alone decides what happens to the conversation (`sessionMoveOf`).
- A hand-off row is drawn in its card, never routed out by `anchorIds`: a team run's call rows all arrive as anchors.