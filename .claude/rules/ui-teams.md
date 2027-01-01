---
description: Teams page — the builder, versions, based teams, a project's people, the project chat, member sheets
paths:
  - "apps/ui/src/renderer/teams/**"
  - "apps/ui/src/renderer/components/instruction-*"
  - "apps/ui/src/renderer/components/member-*"
  - "apps/ui/src/renderer/components/avatar-*"
  - "apps/ui/src/renderer/projects/project-detail*"
  - "apps/ui/src/renderer/projects/project-page-slots*"
  - "apps/ui/src/renderer/components/stage-graph*"
  - "apps/ui/src/renderer/chats/pool-slot-control*"
  - "apps/ui/src/renderer/projects/project-workers*"
  - "apps/ui/src/renderer/projects/project-worker-picker*"
  - "apps/ui/src/renderer/components/floating-status*"
  - "apps/daemon/src/v1/teams/utils/team-overlay*"
  - "apps/daemon/src/v1/teams/utils/agent-pool*"
  - "apps/daemon/src/v1/teams/utils/team-validate*"
  - "apps/daemon/src/v1/teams/utils/stage-validate*"
  - "apps/ui/src/renderer/agents/agent-panel*"
  - "apps/ui/src/renderer/components/connections-window*"
  - "apps/ui/src/renderer/components/mcp-section*"
  - "apps/ui/src/renderer/unsaved-edits*"
  - "apps/daemon/src/v1/teams/utils/run-member-settings*"
---
# Teams

## Page

- A status that comes and goes (a save error, Reloaded, Changed elsewhere) floats over the end of the page or panel (`components/floating-status.tsx`), never in the flow. The scroller under it takes `FLOATING_STATUS_SCROLLER`, so a focused control is never left under a card.
- A team is never drawn as a canvas.
- Every edit on a team's page is written to the layer the page owns (`team-file.ts`), never to an agent or a base from there.
- On screen a based team is its base in a project, never a copy (user decision). **Set up for a project…** is the one way to make such a team, a second one in a project that has its own included (user decision).
- A commit made in a based team's run carries the team's real name, not `shownName`.
- The Projects page shows the people first, one card each, then one `ValueRow` per setting that opens a section (user decision): no tabs, no summary, never a second list of the members. A pool is "Backups" on screen, never cards of its own.
- A team's page is two columns (user decision): the stages with the team's sections under them, and the agents with the team's settings beside. What points at another section of the app is a link at its foot (`foot-links.tsx`), never a row.
- Results is laid out like Usage (user decision). What limits a figure stands in its title or beside its number, at zero too, never behind a "?" alone.
- Improvements stands beside Results, never in its place (user decision). It states figures before and after and never judges them: no "better", "helped" or colour of judgement. Nothing on it starts an analysis: only the setup's Start spends the user's limit. It is read again on `team_analyses_changed` and on a deleted chat too: a card kept as a report on another device records no turn.
- The warning on a card opens the place that fixes the problem and never starts a sign-in, nor does opening MCP servers, hovering a backup or Show (user decision): only a button that says Sign in does.
- On screen a member is an "agent" (user decision); code, files and what agents read keep "member".
- Member pictures are read as `data:` URIs through `AvatarImageLoaderContext`, since the CSP allows no other source. Transcript identity reads the run's snapshot, never the library, and never shows the character.
- Library rows and person cards take activation from `NavListItem`, never a `div role="button"` with a nested button.

## Editing a team

- A new member, block or stage gets a random id, never the first free number: a based team's differences and the statistics are keyed by the id and outlive what was removed.
- `withMemberPatch` (`team-overlay-doc.ts`) is a twin of the daemon's `applyTeamOverlay`.
- When a layer's connection switches (`SWITCH_FIELDS`) first differ from the layer below, all of them are taken over together, without the pool.
- `team-validate.ts`, `member-validate.ts` and `stage-validate.ts` are twins of the daemon's refusals. One refused field would stop every later save, so a problem the daemon would refuse holds autosave in the UI first. A warning never holds a save.
- Fields that reach argv, and a stage's text, refuse NUL only, no stricter: the same schema reads saved YAML.
- MCP servers opens a window instead of a level in the member panel, and a backup's settings stand beside its row (user decision). An unset model or effort is a real answer: there is no "adopt".
- An agent's own panel (`agents/agent-panel.tsx`) fits 1280×800 without scrolling while the role is an ordinary one. The head shows the whole name and role, whatever that leaves for the rows under it.
- People's columns follow the window's width alone: a panel opening beside them moves no card.
- A member's connection switches are member fields and write nothing the CLI keeps. `account-switches.ts` is their one reader and writer, twin of the daemon's `accountSwitchesOf`. A list of picked connections is no longer offered and never rewritten by itself (user decision): it stays in force for the account that has it, and a connection turned on joins it.
- An agent's MCP servers window (`components/connections-window.tsx`) is one for the agent's page, the team's and a chat's Details (user decision): each connection once, with one switch for every account that has it and one an account in the opened row. It always asks for the CLI's own listing (`listed`): what a turn reported names no address. A plain chat keeps `McpSection`, whose switch is the CLI's own.
- Agent pools are capped at the daemon's `MAX_AGENT_POOL_EXTRA_MEMBERS`, whose twin stands in `member-backups.tsx`.
- A stage is edited in the panel beside the list and written by the page's own autosave, with no draft and no Done (user decision).

## What the builder must never lose (pinned in `Teams.spec.tsx`)

- While Edit team is open, reading the team again waits for the dialog to close: a fresh hash under an old draft would write over the change.
- Every write goes through autosave, Edit team's Save included, so whatever holds autosave holds it too.
- A page that keeps edits registers them with `useUnsavedEdits` (`renderer/unsaved-edits.ts`): they are written as the page is hidden, closed, reloaded or quit, and the user is asked before any that cannot be written are lost.
- A chat about a team that opens after the user left the page opens nothing on screen.

## A project's people

- A project's page edits none of its agents or teams: a press opens the agent's or the team's own page, and **the project's own version** is a new team based on the shared one.
- A project's default agent or team is picked from what the project may run (`project-worker-picker.tsx`), never by a rule of its own.
- What belongs to a project is marked by `ProjectDot`, with words beside it or for a screen reader, never a coloured edge.

## A live run

- What a change of a member's settings in a run does to the conversation is decided by the daemon alone (`sessionMoveOf`).
