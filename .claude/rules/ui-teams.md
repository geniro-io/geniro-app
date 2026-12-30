---
description: Teams page — the builder, versions, based teams, a project's people, the project chat, member sheets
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

- A status that comes and goes (a save error, Reloaded, Changed elsewhere) floats over the end of the page or of the phone's member panel (`components/floating-status.tsx`), never in the flow above the cards or fields: nothing moves when it appears. The scroller under it takes `FLOATING_STATUS_SCROLLER`, so a control reached by a key is never left under a card; only a focused control the card would cover is scrolled clear of it.
- The parts under `teams/screen/` hold the state (load, autosave, the followed builder chat, dialogs), composed in `Teams.tsx`; `teams-library.tsx` and `team-page.tsx` draw it. Never a canvas.
- A team stands on its agents, or on the team it is based on: the page keeps the file (`team-file.ts`: `OpenTeam`, its layer over `under`) apart from the assembled team it draws, and every edit is written to the layer the page owns, never to an agent or a base from here. What differs is bold (`OwnValue`), and one press puts it back. A based team left without its lead says so on top and picks one in place.
- On screen a based team is its base in a project, never a copy (owner, 2026-12-30). Its page (`screen/use-project-face.tsx`) is headed by the project under its base (Teams › Dev Team › Shop) and lists only what differs: every kind of change a file can hold has a row in `project-differences.ts`, and agents changed alike share one. Nothing of the base is repeated there, its stages, agents and instructions included; one row opens the base. **Add a change** (`add-change.tsx`) is the way to the rest.
- Where its project is said already (a chat, a picker, a card), a based team is called by its base's name while its own only adds the project's: the daemon's `shownName` (`team-names.ts`), never a rule of the renderer. `useTeamLibrary` puts it in `name`; the library and the team's own page keep both. A commit carries the real name.
- The Projects page shows the people first, one card each (`components/person-card.tsx`), then one `ValueRow` per setting that states its value and opens a section (user decision 2026-12-23): no tabs, no summary, never a second list of the members. A pool is "Backups" on the Teams and Projects pages, a line inside the member and never cards of its own.
- A team's page is two columns (user decision 2026-12-28): the stages as one list (`stage-list.tsx`: who takes the first message, then each stage, numbered by its place in the list as the agents' instructions number it, a fork's alternatives branching off the rail) with rows for Instructions, Knowledge, Memory and Results under it, and on the right the agents as `person-card` rows with the team's settings rows. Narrow and on a phone it is one column in that order: stages, agents, rows, settings. What points at another section of the app is a link at its foot (`foot-links.tsx`), never a row.
- A library file that does not load is a row of its own (`GET /v1/teams/unreadable`), under the team it follows, and never a missing team; its page says why, opens the file on the Mac and starts the chat that repairs it, and turns into the team once the file loads. Its row and its page delete it through the team's own delete question (`TeamDeleteMenu`); the library is not read again while a delete is on its way, so the page under the question stands still. A file whose name cannot be a slug is one of these too (`nameUsable: false`): nothing is filed under it, so its question reads nothing and no chat is offered.
- The library is rows in bands (`library-bands.ts`): a team, under it the team as it is everywhere and the projects it differs in, then the teams of one project, then those the same everywhere; no band while no team differs. However it is grouped, every file is listed once. What a row says differs is the daemon's `differences`, in the words of `difference-words.ts`, which the base's own page uses too.
- The library stands last changed first, as read when it comes on view, and holds that order while it stays there (`library-order.ts`): a team written, broken or repaired elsewhere changes in its place and a new one goes last.
- Every figure, mark and version diff is the daemon's; the heavy statistics read runs only while the tools page or a member's results are on view, and Results itself reads the light one.
- Results is laid out like Usage (owner, 2026-12-30) and shares its parts: the tiles, the period, `stats/charts/day-plot.tsx`, `stats/outcome-bar.tsx`, `stats/share-bar.tsx`. While loading each block stands at its final size, which no answer changes: a tall legend shrinks the plot, a zero keeps its line. Picking another period keeps the figures on screen until the new ones land, and the dates, the time and the trouble shown are always those of the read on screen. What limits a figure stands in its title or beside its number, at zero too, never behind a "?" alone: pull requests are those with a result, tool calls those still saved.
- Only the open team's page asks health with `probe=true`, which starts the user's stdio MCP servers; the library reads the cheap one. Only a red problem stops a run (`TEAM_NOT_READY`).
- The page lists distinct problems, not member findings (`team-problems.ts`). A problem has one wording (`use-member-fixes.tsx`), the same on the card, in the list and in the panel; a project's page has it shorter (`setupWords`). The warning on a card opens the place that fixes the problem and never starts a sign-in, nor does opening Connections (owner, 2026-12-30): only a button that says Sign in does (`MemberFix.signsIn`).
- On screen a member is an "agent" (owner, 2026-12-27); code, files and what agents read keep "member".
- A member's face is `components/member-avatar.tsx`; pictures are read as `data:` URIs through `AvatarImageLoaderContext`, since the CSP allows no other source. Transcript identity reads the run's snapshot, never the library, and never shows the character.
- Import and Export open the Mac's own dialogs: greyed on a paired phone (`ui-chats-composer.md`), and the daemon's two routes, which take a path on the Mac, are behind `DesktopOnlyGuard`.
- Library rows and person cards take activation from `NavListItem`, never a `div role="button"` with a nested button. Never pair `line-clamp-*` with a `display` utility.

## Editing a team

- A new member, block or stage gets a random id, never the first free number: a based team's differences and the statistics are keyed by the id and outlive what was removed.
- The delete dialog opens only once its memories, documents and projects are read (`useTeamDelete`), so nothing in it moves while it is open; until then the menu stays open on a row reading Checking…, and closing it takes the question back. Only memories the dialog asked about may be forgotten: with none found, or a count that failed (the dialog says so), the delete sends `keep`. A refusal is laid over the opening words and scrolls there (`absolute`, `overflow-y-auto`), so no length of it moves or cuts the buttons.
- Document edits are pure functions in `team-doc.ts` and `team-file.ts`; what one layer sets over another is `team-overlay-doc.ts` (`withMemberPatch`), a twin of the daemon's `applyTeamOverlay`, used by the team page and the agent panel alike. Removing a member drops it from every block audience and stage, and hands the trigger to the first member left; the last member cannot be removed. In a based team a base's agent is left out and can be brought back under its own id, never added a second time.
- A pool, an MCP list or an allow list is taken over whole by its first change, and one cleared where the layer below has one is written empty, or it would come back from below. Another CLI starts the server lists over.
- A stored value equal to the one below is no difference: it is not marked or listed, and it stays stored.
- `team-validate.ts`, `member-validate.ts` and `stage-validate.ts` are twins of the daemon's refusals. While one stands, autosave holds, because one refused field would stop every later save, and the header reads Not saved, never Saved. A warning never holds a save.
- Fields that reach argv, and a stage's text, refuse NUL only: the same schema reads saved YAML.
- The member panel is rows that state their value and open one level deeper in the same panel; its model menu is the composer's own. A new member opens on its Name, focused, so none stays unnamed by accident. An unset model or effort is a real answer: there is no "adopt". Switching the CLI starts from that CLI's defaults and clears the MCP lists. Approval modes come from `approvals[]` without `plan`.
- A card names the app and the model; the panel's Model row adds the thinking, and its Account row the account.
- An agent's own panel (`agents/agent-panel.tsx`) fits 1280×800 without scrolling while the role is an ordinary one: who it is with Edit name and role (and New chat, where the host passes `onChat`), then its texts, Runs on and Used in. The head shows the whole name and role, whatever that leaves for the rows under it, which then scroll.
- People stand in two columns, three from 1500px, by the window alone: a panel opening beside them moves no card.
- A member's MCP switches (`mcpDisabled`, `mcpRegistryDisabled`, `mcpAllowed`) are member fields and write nothing the CLI keeps. A project's own servers can be picked only on the project's page (user decision).
- Agent pools are capped at the twin `MAX_AGENT_POOL_EXTRA_MEMBERS`.
- A stage is edited in the panel beside the list (`stage-sheet.tsx`, `stage-list.tsx`) and written by the page's own autosave, with no draft and no Done (owner, 2026-12-27; overrides the Stages dialog). While a stage is refused, its panel says why, autosave writes the rest of the team with the stages last saved, and the header reads Not saved, so leaving asks. Deleting a stage asks, and hands its next stages to the ones before it. `components/stage-graph.tsx` is the chat surfaces' only.

## What the builder must never lose (pinned in `Teams.spec.tsx`)

- Every save quotes the `hash` the team was loaded or saved at. `TEAM_CHANGED` holds autosave and offers Reload; nothing is written over a newer file.
- `readBack` is the one way the open team is read again: on return to the page, on `teams_changed`, at a turn's end. With nothing unsaved it takes the newer file; over unsaved edits it keeps them and reads Changed elsewhere, and only Reload drops them. An answer older than a save that landed meanwhile is asked for again. In a header under 640px (a phone, or beside an open panel) `ChangedElsewhereNotice` says the whole of it, with Reload. While Edit team is open it waits for the dialog to close: a fresh hash under an old draft would write over the change. When only stages are unsaved it settles them against the stages last read or saved (`stagesOver`, `stage-doc.ts`): the list only one side changed stands, and a list changed on both holds autosave until Save mine or Use the new ones, asked beside everything the two sides say differently (`stagesApart`). A read whose hash is taken always becomes those last read stages too: they are what autosave writes in place of refused ones.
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
- What belongs to a project is marked by `ProjectDot`, with words beside it or for a screen reader, never a coloured edge.
- A project's own instruction blocks reach every run there; a based team's reach only that team. Before every turn in the project's chat the page writes what is typed and unsaved.

## A live run

- A member's settings can change for this run only (`chats/run-member-chip.tsx`): each pick applies at once, from the member's next turn, and never touches the saved team. The daemon alone decides what happens to the conversation (`sessionMoveOf`).
- A hand-off row is drawn in its card, never routed out by `anchorIds`: a team run's call rows all arrive as anchors.