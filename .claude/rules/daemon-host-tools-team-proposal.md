---
description: Host tools — read_teams and propose_team, run_team and when a chat may start agents, the builder chat's save_team_change, the deferred team card, and a team run lead's card sinks
paths:
  - "apps/daemon/src/v1/teams/services/team-proposal*"
  - "apps/daemon/src/v1/teams/services/team-cards*"
  - "apps/daemon/src/v1/teams/services/agent-starts*"
  - "apps/daemon/src/v1/teams/services/chat-team*"
  - "apps/daemon/src/v1/teams/utils/agent-start-decision*"
  - "apps/daemon/src/v1/agents/**/users-words*"
  - "apps/daemon/src/v1/agents/**/typed-words*"
  - "apps/daemon/src/v1/mcp/tools/run-team/**"
  - "apps/daemon/src/v1/teams/**/team-reading*"
  - "apps/daemon/src/v1/teams/**/team-chat-instructions*"
  - "apps/daemon/src/v1/agents/**/team-proposal.broker*"
  - "apps/daemon/src/v1/agents/**/team-builder.broker*"
  - "apps/daemon/src/v1/agents/**/project-chat.broker*"
  - "apps/daemon/src/v1/agents/**/project-instructions.broker*"
  - "apps/daemon/src/v1/agents/**/goal-writers.broker*"
  - "apps/daemon/src/v1/agents/**/any-team-or-project*"
  - "apps/daemon/src/v1/agents/**/host-teams*"
  - "apps/daemon/src/v1/agents/**/host-project-instructions*"
  - "apps/daemon/src/v1/mcp/tools/read-teams/**"
  - "apps/daemon/src/v1/mcp/tools/propose-team/**"
  - "apps/daemon/src/v1/mcp/tools/save-team-change/**"
  - "apps/daemon/src/v1/mcp/tools/save-project-instructions/**"
  - "apps/daemon/src/v1/mcp/tools/team-edit-args*"
  - "apps/daemon/src/v1/mcp/tools/project-block-args*"
---
# Host tools — team proposals and the lead's cards

- Who may (user decisions): every chat, and a team run's LEAD in its own conversation, may read and change any team or project, each change behind the same card; never another member, and never the lead answering a call. What a call leaves unnamed is the chat's own team or project (`proposalTargetOf`), never the model's guess.
- The write is `TeamProposalService`'s, never the agent's. A NEW team is sent whole; a library team is changed by `edits` + `replaces`, an overlay by `overlay` + `overlayProjectId`, a project's blocks by `project`, together on ONE card with a required `summary` and `reason`.
- A proposal is checked with the strict `TeamSchema` (never `TeamYamlSchema`, whose default would make an agent `approval: 'auto'`) and `assertRunnable`; one that fails raises no card. A builder chat's change to its own team, and an overlay alone, skip `assertRunnable`: a team is built up over several changes. The slug, the file's hash, the overlay's hash and the project's instructions revision are fixed when the card is raised; if one has moved by Approve, nothing at all is written.

- A change to a team based on another lands on the shared team, and what only the project's team holds in its own file, on the same card; the card names the teams it reaches (`reaches`) and, where the change can be kept in the project's team alone, offers **Only in …** (`TEAM_CARD_ONLY_HERE`).
- `save_agent` changes one agent on a resource card of its own and never sets an account.

## The card

- A project team's change carries a `view` (`overlay-view.ts`): the team as it runs before and after. It is a summary and never claims to be whole; `diffText` is the diff of the very file an approval writes, a new one included: the store makes its text the way the save does (`definitionAsSaved`, `newBasedTeam`), and it holds every line written. The card always carries it. Never work out what the summary leaves out. Both sides are assembled by `previewChanges`, which notes the settings as a save does (`asSaved`), so the card shows the team the write makes.
- DEFERRED: the tool answers at once and the verdict reaches the agent as the run's next message, so no tool-call deadline expires it. One per run in `Run.pendingTeamProposal`, retired only by a newer proposal, an archive or teardown, rehydrated at boot. The boot reconcile never writes it off.
- On Approve: clear the column, then write (hash re-checked BEFORE the backup), then the verdict row with its `outcome` (twin of the renderer's `readProposalOutcome`), then the message. A project half is written first and put back when the team write fails.
- It counts as `awaiting` only while no turn runs. A verdict pressed while a turn runs, or while a deferred question, plan or project card stands (a new turn would retire it unanswered), is HELD and sent as a turn of its own.
- It lists every agent that runs in `auto`, pool members included, worked out by the daemon.
- A team run lead's cards are owned by `TeamCardsService` (the team twin of the chat's): its verdict wakes the lead; its project card stands in `Run.pendingTeamProjectCard`, never `Run.pendingQuestion`.

## Reading, the builder and profiles

- A builder chat reads its team through `read_teams`, never with file tools (a library team passes what one tool result carries); every long answer is paged and names the hash. Its `save_team_change` is a check only. It writes YAML itself only to repair a file refused `TEAM_UNREADABLE`.
- An analysis keeps `save_team_change` for what the user applied from its card; `propose_team` is for a change the user asks for in words.
- `read_teams` is not auto-approved in an ordinary chat or for a team's lead (the user's data outside the chat); the lead's `save_plugin` asks too. It shows every `configDir` as a token, so no profile path reaches the provider; a refusal shows tokens too, and a YAML error its first line only.
- A `configDir` a proposal names must be one the replaced team already records for that CLI or a profile Geniro knows for that CLI (`CliProfilesService`); else no card, never a guess. A board card's profile never counts as known: an agent writes it itself.
- Pictures are read by a published page's rules and held uncropped; Approve writes only the crop the window made, and nothing when none came. A path never reaches a row or a team file.

## `run_team` (user decisions)

- `team` starts agents from an ordinary chat, one that leads some already or is a saved agent's included (`startableChatReason`); `edits` changes them, or a saved team's run from its lead. Both forms list ONE description and schema, since claude keeps the schema a chat loaded. "Build a team" for a job now goes here, only a team to save to `propose_team`. A saved team's run, its members and system chats start nobody this way.
- **What becomes of a start** is `agentStartDecision` alone (`utils/agent-start-decision.ts`), first match wins: nobody here, `NOBODY_HERE`; the agent's own idea after a "Not now" in this chat, `DECLINED_HERE`; its second on one message, `SUGGESTED_ALREADY`; a pause card standing, `CALLS_PAUSED`; more than `CALLS_PER_MESSAGE` calls with these, the pause card and none of them; its own idea, one card; asked for but in any mode other than `auto` or on another account, one card; else they start with no card. One question for the whole group, never one an agent.
- **Asked** is what the daemon finds, never what the agent says: `user_words` stand whole in what the user typed in the chat's open turn, or in the turn whose question their answer opened this one with (`UsersWordsService.asked`). Only a row with `typedAt` counts, stamped by the composer's routes with the time of the press: a first message written by a card, a schedule or the manager, an import and a card's words have none. A quote with the lines that go on in it unmarked (a closed question's answer sent as a message quotes the agent), code in any form Markdown draws as code (fenced, indented, inline), the question's own words and words already spent on a start prove nothing. Whether the words ask for agents at all is the agent's to judge by the tool's text, which tells it that a bare yes does not, and that a yes typed beside the card asks for a new card, never for the CLI's own sub-agents (user decision 2027-01-01, never a list of words).
- A card's verdict opens a turn of Geniro's own (`CARD_VERDICT_ROW`), never a message in the user's name: the card already says what they chose, and quotes the note they typed. The Start card of `start_thread` is the exception: its answer opens no turn, and a note typed on it goes out once, as the user's own message (`deliverOwnedCardNote`), in a turn apart from any verdict's. A verdict that could not be told leaves a warning. A row Geniro writes for another pressed card carries `byGeniro`; nothing may read it as the user's words, the manager's proof (`answer_question`, `plugin_item`) included. The note alone is their words, and proof to the manager in the turn it opens (`verdictsOf`, `saidInOpenTurn`), except where the field holds why the act failed; it never counts as asking a chat to start agents.
- **Start** takes the card down and puts every call in `Run.pendingAgentCalls` in ONE write; the daemon makes them (`agents-library.md` → _Calls from a chat_), so no agent gets a card of its own. Each call keeps the words that asked for it, so the line that says what began quotes every request, also when its first agent was taken back. A note on Start reaches the lead as its next message, with the same quiet row as any verdict and never a line of Geniro's that quotes it, and allows exactly one `add` or `update` with no card in that turn; every other edit, and one naming a profile or an agent, goes on a card.
- **"Not now"** on the agent's own idea stops `run_team` ideas in this chat for good (`Run.agentSuggestionsDeclinedAt`), and `call_agent` of a saved agent not in the chat yet until the user next types here, in every mode and from every member and script (`ChatGrants.declineNewAgents`). The places that decide a permission card ask it too, so no "Call X?" card is raised for a call that will be refused; a card skipped for this never lets the call through once the ban is lifted. The note on "Not now", a message typed before it, a card's answer and the manager's message lift nothing. Decline on a start the user asked for bans nothing.
- A message typed after an agent's own idea came up closes that card with no answer; one already in the queue does not. A card for a start the user asked for stays.
- A new agent takes the lead's approval mode as it runs now (`plan` becomes `ask`, and Start takes the chat out of plan mode); the request cannot name one. It takes the lead's account when the CLI is the same. Its id is made free before the card is built (`freeMemberId`): Start reads an agent by its id, so one shared with an agent the chat has or had would start that one.
- A chat's team is never written to the library. A change is applied to the run's own copy, pinned to its hash, never to the library file, an overlay or `teamBaseSnapshot`. Removing the lead is refused.