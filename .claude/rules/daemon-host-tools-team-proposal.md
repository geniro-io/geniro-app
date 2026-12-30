---
description: Host tools — read_teams and propose_team, the builder chat's save_team_change, the deferred team card, and a team run lead's card sinks
paths:
  - "apps/daemon/src/v1/teams/services/team-proposal*"
  - "apps/daemon/src/v1/teams/services/team-cards*"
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

- `start` is for an ordinary chat, `change` for a team run's lead; both list ONE description and schema, since claude keeps the schema a chat loaded. "Build a team" for a job now goes here, only a team to save to `propose_team`. It is called in plan mode too: the card changes nothing until Start.
- Start makes the chat's own agent the lead, on its own session. A new agent takes the chat's own approval mode (`plan` becomes `ask`), one added later the lead's; the request cannot name one. Refused with no card for a missing CLI, a team that cannot run, or open work in the chat (`promotionBlockers`). The press waits for the chat's turn to end, checks again, then promotes by a compare-and-set (`TeamExecutorService.promoteChat`). A chat team is never written to the library.
- A note typed on Start allows exactly one `add` or `update` with no card while the opening turn runs; every other edit, and one naming a profile or an agent, goes on a card.
- A change is applied to the run's own copy, pinned to its hash, never to the library file, an overlay or `teamBaseSnapshot`. Removing the lead is refused.