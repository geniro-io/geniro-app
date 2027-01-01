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
---
# Teams

## Page

- A status that comes and goes (a save error, Reloaded, Changed elsewhere) floats over the end of the page or panel (`components/floating-status.tsx`), never in the flow: nothing moves when it appears. The scroller under it takes `FLOATING_STATUS_SCROLLER`, so a focused control is never left under a card.
- The parts under `teams/screen/` hold the state, composed in `Teams.tsx`; `teams-library.tsx` and `team-page.tsx` draw it. Never a canvas.
- The page keeps the file (`team-file.ts`: `OpenTeam`, its layer over `under`) apart from the assembled team it draws, and every edit is written to the layer the page owns, never to an agent or a base from here. What differs is bold (`OwnValue`), and one press puts it back.
- On screen a based team is its base in a project, never a copy (user decision). Its page (`screen/use-project-face.tsx`) lists only what differs, and every kind of change a file can hold has a row in `project-differences.ts`. A row sets an agent against what taking the change back would leave: the base, or the rule for every agent of an app (`allMembers`). Whether a member may be taken out is `whyStays` alone. Nothing of the base is repeated there; one row opens the base. **Set up for a project…** is the one way to make such a team, a second one in a project that has its own included (user decision).
- Where its project is said already (a chat, a picker, a card), a based team is called by its base's name while its own is exactly the base's and the project's: the daemon's `shownName` (`team-names.ts`). `useTeamLibrary` puts it in `name`, and gives `fullNames` for a place that does not say the project (the search over all chats, a notification); the library and the team's own page keep both. A commit carries the real name.
- The Projects page shows the people first, one card each (`components/person-card.tsx`), then one `ValueRow` per setting that opens a section (user decision): no tabs, no summary, never a second list of the members. A pool is "Backups" on screen, a line inside the member and never cards of its own.
- A team's page is two columns (user decision): the stages as one list with rows for the team's sections under it, and the agents with the team's settings beside it; one column in that order when narrow and on a phone. What points at another section of the app is a link at its foot (`foot-links.tsx`), never a row.
- A library file that does not load is a row of its own (`GET /v1/teams/unreadable`), never a missing team; its page says why, opens the file on the Mac and starts the chat that repairs it. The library is not read again while a delete is on its way, so the page under the question stands still. For a file whose name cannot be a slug (`nameUsable: false`) nothing is filed, so its question reads nothing and no chat is offered.
- The library is rows in bands (`library-bands.ts`); however it is grouped, every file is listed once. What a row says differs is the daemon's `differences`, in the words of `difference-words.ts`, which the base's own page uses too.
- The library stands last changed first, as read when it comes on view, and holds that order while it stays there (`library-order.ts`): a change elsewhere never moves a row under the user's hand.
- Every figure, mark and version diff is the daemon's; the heavy statistics read runs only while the tools page or a member's results are on view.
- Results is laid out like Usage (user decision) and shares its parts. While loading each block stands at its final size, which no answer changes. Picking another period keeps the figures on screen until the new ones land, and the dates shown are always those of the read on screen. What limits a figure stands in its title or beside its number, at zero too, never behind a "?" alone.
- Improvements stands beside Results, never in its place (user decision). It states figures before and after and never judges them: no "better", "helped" or colour of judgement. Nothing on it starts an analysis: only the setup's Start spends the user's limit. It is read again on `team_analyses_changed` and on a deleted chat too (`alsoOn`), because a card kept as a report on another device records no turn.
- Only the open team's page asks health with `probe=true`, which starts the user's stdio MCP servers; the library reads the cheap one. Only a red problem stops a run (`TEAM_NOT_READY`).
- The page lists distinct problems, not member findings (`team-problems.ts`), and what an agent needs as tasks grouped by what to do about them, never one line per finding (`setup-task-list.ts`). The warning on a card opens the place that fixes the problem and never starts a sign-in, nor does opening MCP servers, hovering a backup or Show (user decision): only a button that says Sign in does.
- On screen a member is an "agent" (user decision); code, files and what agents read keep "member".
- A member's face is `components/member-avatar.tsx`; pictures are read as `data:` URIs through `AvatarImageLoaderContext`, since the CSP allows no other source. Transcript identity reads the run's snapshot, never the library, and never shows the character.
- Import and Export open the Mac's own dialogs: greyed on a paired phone (`ui-chats-composer.md`), and the daemon's two routes, which take a path on the Mac, are behind `DesktopOnlyGuard`.
- Library rows and person cards take activation from `NavListItem`, never a `div role="button"` with a nested button.

## Editing a team

- A new member, block or stage gets a random id, never the first free number: a based team's differences and the statistics are keyed by the id and outlive what was removed.
- The delete dialog opens only once its memories, documents and projects are read (`useTeamDelete`), so nothing in it moves while it is open. Only memories the dialog asked about may be forgotten: with none found, or a count that failed (the dialog says so), the delete sends `keep`. A refusal is laid over the opening words and scrolls there, so no length of it moves or cuts the buttons.
- The step after the example team (`fit-team.ts`) neither reads the repository nor writes the team: it makes the folder a project that works with the team and sends one brief to that project's chat, whose agent proposes the change on a card. Who works in the folder is read again at the press, and a folder another team or agent works in is never switched. A press again after a failure goes on with the same project, chat and message.
- Document edits are pure functions in `team-doc.ts` and `team-file.ts`; what one layer sets over another is `team-overlay-doc.ts` (`withMemberPatch`), a twin of the daemon's `applyTeamOverlay`. Removing a member drops it from every block audience and stage and hands the trigger to the first member left; the last one cannot be removed. In a based team a base's agent is left out and can be brought back under its own id, never added a second time.
- A pool or an MCP list is taken over whole by its first change, and one cleared where the layer below has one is written empty, or it would come back from below. The connection switches (`SWITCH_FIELDS`) are taken over together and without the pool. Another CLI keeps what is off, by name.
- A stored value equal to the one below is no difference: it is not marked or listed, and it stays stored.
- `team-validate.ts`, `member-validate.ts` and `stage-validate.ts` are twins of the daemon's refusals. While one stands, autosave holds, because one refused field would stop every later save, and the header reads Not saved, never Saved. A warning never holds a save.
- Fields that reach argv, and a stage's text, refuse NUL only: the same schema reads saved YAML.
- The member panel is rows that state their value and open one level deeper in the same panel; its model menu is the composer's own. MCP servers opens a window instead (`member-connections.tsx`), and a backup's settings stand beside its row (`member-backups.tsx`, user decision). An unset model or effort is a real answer: there is no "adopt". Switching the CLI starts from that CLI's defaults and keeps what connections are off. Approval modes come from `approvals[]` without `plan`.
- An agent's own panel (`agents/agent-panel.tsx`) fits 1280×800 without scrolling while the role is an ordinary one. The head shows the whole name and role, whatever that leaves for the rows under it.
- People's columns follow the window's width alone: a panel opening beside them moves no card.
- A member's connection switches (`mcpDisabled`, `mcpRegistryDisabled`, `mcpByAccount`, an old `mcpAllowed`) are member fields and write nothing the CLI keeps. `account-switches.ts` is their one reader and writer, twin of the daemon's `accountSwitchesOf`; opening a window writes no file. A switch in a layer above (a team, a based agent) stores all four fields there, and "Use …'s again" drops them. A list of picked connections is no longer offered and never rewritten by itself (user decision): it stays in force for the account that has it, and a connection turned on joins it.
- An agent's MCP servers window (`components/connections-window.tsx`) is one for the agent's page, the team's and a chat's Details (user decision): each connection once, where it is on and off in words, with one switch for every account that has it and one an account in the opened row. Rows of two accounts join only on the daemon's `sameKey`, never on a name, and two connections of one account never do. It always asks for the CLI's own listing (`listed`): what a turn reported names no address. What was never signed in to on any account is folded and is nobody's to do; `everWorked` tells it from a lost sign-in. What could not be read or saved stands in its foot, in sight wherever the list is scrolled to, and moves no row. A plain chat keeps `McpSection`, whose switch is the CLI's own.
- Agent pools are capped at the twin `MAX_AGENT_POOL_EXTRA_MEMBERS`.
- A stage is edited in the panel beside the list (`stage-sheet.tsx`, `stage-list.tsx`) and written by the page's own autosave, with no draft and no Done (user decision). While a stage is refused, its panel says why and autosave writes the rest of the team with the stages last saved. Deleting a stage asks, and hands its next stages to the ones before it. `components/stage-graph.tsx` is the chat surfaces' only.

## What the builder must never lose (pinned in `Teams.spec.tsx`)

- Every save quotes the `hash` the team was loaded or saved at. `TEAM_CHANGED` holds autosave and offers Reload; nothing is written over a newer file.
- `readBack` is the one way the open team is read again: on return to the page, on `teams_changed`, at a turn's end. With nothing unsaved it takes the newer file; over unsaved edits it keeps them and reads Changed elsewhere, and only Reload drops them. An answer older than a save that landed meanwhile is asked for again. While Edit team is open it waits for the dialog to close: a fresh hash under an old draft would write over the change. When only stages are unsaved it settles them against the stages last read or saved (`stagesOver`, `stage-doc.ts`): the list only one side changed stands, and a list changed on both holds autosave until the user picks (`stagesApart`). A read whose hash is taken always becomes those last read stages too: they are what autosave writes in place of refused ones.
- Every write goes through autosave, Edit team's Save included, so whatever holds autosave holds it too.
- A page that keeps edits registers them with `useUnsavedEdits` (`renderer/unsaved-edits.ts`): they are written as the page is hidden, closed, reloaded or quit, and the user is asked before any that cannot be written are lost.
- The page follows, of the chats about the team (or the project), the one at work, else the last used (`useFollowedChat`'s `oneOfSeveral`): an earlier chat can be continued.
- Autosave is paused while the builder chat's agent works. Before every turn there the `team:<slug>` guard waits for a running re-read, reads the team again, then writes the editor. The post-turn re-read compares against the last load or save, never against the editor; it never replaces edits held while the agent worked: over them the page reads Changed elsewhere.
- Leaving by any path, a chat card's Open team included, waits for `flush`; when it fails the page stays and asks before dropping the edits. A late answer for another team is dropped.
- Every save writes `normalizedTeam`, with an empty stage list ABSENT, never `[]`: a dropped field would be lost or loop autosave.
- `RunDto.awaiting` is three-state: absent asserts nothing, `null` clears.
- Change with chat opens the chooser when there are earlier chats and never touches them. Continuing one goes through its `reopen` route first, which briefs it on the team or project as it stands; a team's chat also drops an older project binding, so it edits the shared team. An answer that lands after the user left opens nothing.
- Restoring a version flushes autosave, quotes the loaded hash and re-opens the team from disk; it is held while the builder works or the copy is stale. The daemon keeps a backup.

## A project's people

- The project's page shows who works there: its default agent or team, each member with what differs there in bold, then the agents and teams that live in it (`projects/project-workers.tsx`). It edits none of them: a press opens the agent's or the team's own page, and **the project's own version** is a new team based on the shared one.
- Its default is picked from what the project may run (`project-worker-picker.tsx`), never by a rule of its own.
- **GitHub account** (`code-accounts/code-account-row.tsx`) is the one place a project's account is chosen. "Same as Settings" is no choice (null), and picking the default account stores none. A project that made a choice keeps the row wherever its code is, since the choice still applies and is taken back there; a line says when git does not go by it (an address that is not github.com, or one with a password in it). The repository is the one git pushes to; several push addresses name none. A chosen account `gh` no longer holds reads Signed out, never the default one's name. An access that was not read says so and never keeps an account from being picked.
- What belongs to a project is marked by `ProjectDot`, with words beside it or for a screen reader, never a coloured edge.
- A project's own instruction blocks reach every run there; a based team's reach only that team. Before every turn in the project's chat the page writes what is typed and unsaved.

## A live run

- A member's settings can change for this run only (`chats/run-member-chip.tsx`): each pick applies at once, from the member's next turn, and never touches the saved team. The daemon alone decides what happens to the conversation (`sessionMoveOf`).
- A hand-off row is drawn in its card, never routed out by `anchorIds`: a team run's call rows all arrive as anchors.