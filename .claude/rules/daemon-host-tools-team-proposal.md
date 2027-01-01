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
  - "apps/daemon/src/v1/teams/utils/overlay-view*"
  - "apps/daemon/src/v1/teams/utils/team-snapshot*"
---
# Host tools — team proposals and the lead's cards

- Who may (user decisions): every chat, and a team run's LEAD in its own conversation, may read and change any team or project, each change behind the same card; never another member, and never the lead answering a call.
- A proposal is checked with the strict `TeamSchema`, never `TeamYamlSchema`, whose default would make an agent `approval: 'auto'`.

- A change to a team based on another lands on the shared team, and what only the project's team holds in its own file, on the same card.

## The card

- The `view` on a project team's card (`overlay-view.ts`) is a summary and never claims to be whole. `diffText` is the diff of the very file an approval writes, and the card always carries it. Never work out what the summary leaves out.

## Reading, the builder and profiles

- A builder chat reads its team through `read_teams`, never with file tools (a library team passes what one tool result carries).
- `read_teams` is not auto-approved in an ordinary chat or for a team's lead (the user's data outside the chat). No profile path reaches the provider: `read_teams` shows every `configDir` as a token; so does a refusal, and it shows a YAML error's first line only.

## `run_team` (user decisions)

- `team` starts agents from an ordinary chat, one that leads some already or is a saved agent's included; `edits` changes them, or a saved team's run from its lead. Both forms list ONE description and schema, since claude keeps the schema a chat loaded. "Build a team" for a job goes to `run_team`, only a team to save to `propose_team`. A saved team's run, its members and system chats start nobody this way.
- **What becomes of a start** is decided by `agentStartDecision` alone (`utils/agent-start-decision.ts`). One question is asked for the whole group, never one an agent.
- **Whether the user asked** is what the daemon finds in the words they typed (`UsersWordsService.asked`), never what the agent says. A miss costs one card, never a start nobody asked for. Whether those words ask for agents at all is the agent's to judge by the tool's text, never by a list of words (user decision).
- A card's verdict opens a turn of Geniro's own (`CARD_VERDICT_ROW`), never a message in the user's name. A row Geniro writes for a pressed card carries `byGeniro`: nothing may read it as the user's words, the manager's proof (`answer_question`, `plugin_item`) included.
- **"Not now"** on the agent's own idea stops `run_team` ideas in this chat for good, and `call_agent` of a saved agent not in the chat yet until the user next types here.
- A new agent takes the lead's approval mode as it runs now (`plan` becomes `ask`); the request cannot name one.
- A chat's team is never written to the library. A change is applied to the run's own copy, pinned to its hash, never to the library file, an overlay or `teamBaseSnapshot`. Removing the lead is refused.
