---
description: Saved agents and based teams — files, inheritance, places, the split of a team change, calls from a chat, import and export
paths:
  - "apps/daemon/src/v1/agent-library/**"
  - "apps/daemon/src/v1/teams/services/team-store*"
  - "apps/daemon/src/v1/teams/services/team-overlay*"
  - "apps/daemon/src/v1/teams/services/team-library*"
  - "apps/daemon/src/v1/teams/services/library-exchange*"
  - "apps/daemon/src/v1/teams/services/agent-calls*"
  - "apps/daemon/src/v1/teams/services/run-agent-rows*"
  - "apps/daemon/src/v1/agents/**/result-line*"
  - "apps/daemon/src/v1/teams/services/saved-agent-card*"
  - "apps/daemon/src/v1/teams/utils/team-resolve*"
  - "apps/daemon/src/v1/teams/utils/team-split*"
  - "apps/daemon/src/v1/teams/utils/library-exchange*"
  - "apps/daemon/src/v1/migrations/utils/m0009-*"
  - "apps/ui/src/renderer/agents/**"
  - "apps/ui/src/renderer/teams/team-file*"
---
# Saved agents and based teams

An agent is a file of its own (`<userData>/agents/<id>.agent.yaml`); a team is a file naming agents (`members[] = {id, uses, changes}`). Everything that runs or shows a team reads it assembled (`TeamStoreService.get`), never the raw file.

## Inheritance (user decisions)

- One rule for agents and teams: what is based on another stores only what differs and follows the base on every start, with no "update" button. One level only: nothing is based on something based (`library-scope.ts` refuses it on every write, import and tool).
- A based team stores member differences, added agents (`add`), left out ones (`without`), texts of its own for the base's blocks (`blockTexts`), blocks turned off here (`blocksOff`), blocks of its own and its lead. Stages, limits, lessons and commit marking are always the base's; wanting others is **Make independent**.
- A member keeps its `id` whatever agent stands behind it: statistics, sessions and block audiences are keyed by it.
- A difference in the model settings names the CLI it was written for (`forAgent`); once the base runs another CLI it sleeps, all but the approvals, and the page says so.
- A setting put back to the CLI's own default over a value below is stored as null; omitted means the value below.
- Once the base has an agent a based team had added itself, the agent is there once, under the base's id, with what the based team set (`byRunIds`); the page is given the differences by those ids.
- A lead left out of a based team falls back to the base's; with neither, the team still opens, with no trigger, so its page can pick one, no save of its own leaves it so, and the start is refused `TEAM_LEAD_MISSING` by the team's name. The base's page asks before it makes such an agent the lead.
- A based file that cannot be read, or whose base cannot, REFUSES its runs and names the file, the project's default included when the run was named by the base. It never runs as the base: that would drop the project's account and approvals silently.
- A file that cannot even be opened is known by where it stood when it last loaded (`KnownPlaces`, kept beside the agents). One that never said what it is, never read or torn from the start, is listed as unreadable and stands in for nothing: refusing for it would stop every project. Starts and calls resolve a name through the same `lookUp`.

## Places and names

- A name is one stored string, "Name · Job title" (`splitName` / `joinName` in `teams/member-person.ts`), and two fields on screen (user decision 2026-12-27). Opening an agent never writes: an odd spacing in an old name stays until one of the fields is edited, and the placeholder of an empty job title is never saved.

- An agent or a team lives in every project or in one. One of another project's is `UNKNOWN_AGENT` / not listed there; a shared team cannot name a project's agent. This is checked when a file is assembled too, so an edit by hand is refused by name (`BASE_ELSEWHERE`, `TEAM_AGENT_ELSEWHERE`) and never runs.
- In a project that has its own team based on a shared one, the shared one is not offered, and its slug means the project's team (`lookUp`). Cards, schedules, run configurations and calls keep the slug they were given. Two based on the same one with neither the project's default is refused, naming both.
- `insteadOf` keeps that standing for one made independent, through every later save but a move to every project.
- `isDefaultTeam` / `projectsOn` are the only answer to "does this project run on this team"; never compare `Project.teamSlug` with a run's slug.
- A run stores the base slug in `Run.teamId` and what it worked as in `Run.teamChild`. Documents, memory, versions, analyses and lessons belong to the base; statistics are the base's total and a share per based team. `Run.workerName` is the name to show once the file is gone.
- Whatever names an agent or a team (projects, open cards, schedules, run configurations, teams, what is based on it) blocks its delete and its move, with the list (`LibraryPlacesService`; a module adds its own source). The answer goes with the refusal, never a cascade.

## Writing

- Every library write runs under `libraryLock`, whole or not at all over every file it touches (`writeFilesTogether`), and is checked by assembling the result before anything lands. The hash covers the file, its agents and its base; a write quoting an older one is refused.
- The change is noted in `agents/.writing.json` until it is whole: one a stop cut off is taken back before the libraries are next read (`recover`), all but a file somebody wrote since. An import's documents are part of the same change and filed before its files (`first`), so nobody can start what is not whole yet; after a stop, or where a refused import could not take one back, they go at boot (`settleInterrupted`), and the note stays until they are gone or the next write takes its place. A new file never lands over one that appeared meanwhile (`FILE_APPEARED`).
- A whole team sent by a card, an analysis or a restored version is taken apart (`team-split.ts`): who a member is goes to its agent, each setting goes back to the layer its value came from, a new member becomes a saved agent (or the one that reads the same). A split that would not read back as it was sent writes nothing (`TEAM_NOT_SPLIT`).
- A change says before it is approved which teams it reaches. A version's restore reads it from the split it will write (`reachOfSave`).
- Restoring a version never touches the "can be called" tick.

## Calls from a chat

- Any chat but a system one gets the call tools. The tick says whether OTHER agents may call this one; the user's own chat may call any agent it can see. Default: off.
- The first call or start (`run_team`: `daemon-host-tools-team-proposal.md`) of a plain chat turns it into a chat its agent leads (`promoteChat`) once its turn ends; a running command, a monitor or an open card holds the calls, which say what they wait for (`hold`) and go by themselves. In a chat that leads agents already they are made inside its running pass, else in one of their own that opens no lead turn (`openCallPass`).
- An accepted call is stored (`Run.pendingAgentCalls`) before it is acknowledged, so a restart does not lose it. It is known by its `launchId`, which `call_started` repeats: names, titles and call ids recur, and two alike must both start, each once. A cause that passes is tried again; one that does not (a CLI not installed, an agent deleted) ends the call as failed with its reason.
- Stop takes back every call not begun yet, at the press, never one accepted later; **Don't start** takes back one and tells the lead.
- In a saved team's run only the lead or the user brings an agent in; it joins that run only. The team's file is never written. Its colleagues hear of it in their next message, never through their instructions: those are in `sessionKey`, and a change would restart every kept process.
- A called agent is never freer than the chat that calls it (`heldTo`), and one with no account of its own runs on the lead's when the CLI is the same. Both are read from the pool slot running now (`ownRunner`), never from one picked for the next turn.
- A run where nobody can answer refuses an agent that asks (`NEEDS_PERSON`), never waits; a schedule worked by a saved agent that asks, or whose backup does, is refused before a thread is made, by the start itself, on the copy of the agent the run takes (`startRun`). Nobody can answer where the autopilot or a schedule had the last word (`Run.attended`, null follows how the run was started).
- A chat its agent leads is run again through its own route (`POST /v1/teams/runs/:runId/retry`): the failed message again, as the lead's turn, with `retryOf`. A saved team's run has none (`NOT_A_CHAT_RUN`).
- Only a turn a message of the user's opened is run again. A turn Geniro opened, a called agent's answer among them, is refused, never replaced by an earlier message (the plain chat's answered turns bound it), and the transcript and the Inbox offer no Retry for it (`unsendableRows`, `retryRefused`).
- The approval of such a chat is changed for its lead alone (`PUT …/members/:memberId/approval`), from its next turn; everyone it called is held to a stricter one and never made freer. A chat a board card started works in `auto` on every pass, so its mode is neither offered (`leadTakesApproval`) nor taken.
- The chat's turn slot is held from the check for what is in the way until the run is a team (`claimTurn`), taken like any message's only once the last turn's ending is on the run row (`lastEndingWritten`), or that ending would read as the end of the agents' work; and an accepted call leaves `Run.pendingAgentCalls` only once the pass has made it. Until then it is kept from every other attempt to start it (`beingMade`): a card that stood long leaves several, all let go at once.
- `CALLS_PER_MESSAGE` calls without a word from the user pause a chat: a card with the user there, `CALLS_SPENT` under the autopilot. A saved team's run has no such pause. Each call takes its place in the run's queue before it is made (`takeCall`), so calls made at once cannot share the last one.

## The agents under a chat

- `Run.agentRows` (`RunAgentRowsService`, its one writer) is what the chat list draws under an ordinary chat: one row a conversation of its lead with an agent, and one a call not begun yet. A row stands while its agent works or waits, and after its end until the user next types in the chat; a press on a card, a queued message and Geniro's own turns remove none. A saved team's run and a system chat have none.
- `line` is the first line of the agent's report that says something, unmarked and past a table (none: it was done with no report, and both places say so), or, for a failure, its error with its code but without what that tells its caller to do (`withoutCallerHints`; `utils/result-line.ts`), which the renderer words with `callErrorOf` in the list and the transcript alike; it never cuts one of its own.

## The manager as a saved agent

- The command center's manager stays a plain chat (`Run.teamId` null), never a team of one: its tools, wakes and brief are bound to that. `Run.agentId` names its agent and `Run.agentCopy` keeps what only the agent's file says: instructions, character, server switches. Model, account, compaction and approvals become the chat's own settings at the start and are changed there.
- The copy follows the file before each turn (`ChatService.followSavedAgent`). An agent deleted, moved into one project or no longer readable leaves the last copy, so its limits never lapse; one moved to another CLI keeps the copy's server names, which are names in the first.
- Neither side widens the other: the start takes the stricter of the two approvals, and one the CLI does not offer is refused, never replaced by a freer one. The agent's words stand ahead of the manager's brief, which says that its own rules win.
- An agent of one project is refused (`AGENT_NOT_HERE`): the manager has no project. The agent's pool is not used: a plain chat has none.

## Files to share

- An exported file carries the agents, the differences, the ticked documents and, for a based team, its base. Never an account folder, a commit address, a project id or a comment (`library-exchange.ts`).
- Import writes nothing until Approve, never changes what the library holds, starts every imported agent in `ask` with the tick off, one based on another included whatever its base is set to here, and puts its documents up for review. A document keeps its handle unless the place it lands in has it; the preview names the one it gets then.

## Migration 0009

- Turns each inline member into an agent and each project overlay that applied into a team based on the shared one, compared field by field with what ran before, before anything is written. A folder that cannot be listed is asked for each project's own file; differences nobody could read become a team that refuses its runs. What a card took from its project, the context window included, is written on the card. `teams/overlays/` and the project's old run columns stay for this release: never delete them.
- A `library` step runs right after the schema sync, before listen. Its files land first, the rows and the journal in one transaction after; one cut off between them puts the files back on the next launch and starts over; a way down cut off there finishes the rows.