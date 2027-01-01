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
  - "apps/daemon/src/v1/teams/utils/team-from-workflow*"
  - "apps/daemon/src/utils/write-files-together*"
---
# Saved agents and based teams

Everything that runs or shows a team reads it assembled (`TeamStoreService.get`), never the raw file.

## Words

- "Graph" and "node" survive only for teams written before members (the legacy reader, `teamFromWorkflow`), the stage graph, the stored payload keys `nodeId` / `callerNodeId` / `calleeNodeId`, and the run-state code over the `node_state` table. "Workflow" stays only where it is someone else's word: Claude Code's own dynamic workflows, GitHub Actions, and the readers of rows stored before the rename.

## Inheritance (user decisions)

- One rule for agents and teams: what is based on another stores only what differs and follows the base on every start, with no "update" button. One level only: nothing is based on something based.
- Stages, limits, lessons and commit marking are always the base's; wanting others is **Make independent**.
- A member keeps its `id` whatever agent stands behind it: statistics, sessions and block audiences are keyed by it.
- A based file that cannot be read, or whose base cannot, refuses its runs, the project's default included. It never runs as the base instead: that would drop the project's account and approvals silently.

## Places and names

- A name is one stored string, "Name · Job title", and two fields on screen (user decision).

- Where a project has its own team based on a shared one, cards, schedules, run configurations and calls keep the shared slug they were given; it means the project's team (`lookUp`).
- `isDefaultTeam` / `projectsOn` are the only answer to "does this project run on this team". Never compare `Project.teamSlug` with a run's slug.
- A run stores the base slug in `Run.teamId` and what it worked as in `Run.teamChild`. Documents, memory, versions, analyses and lessons belong to the base.
- Whatever names an agent or a team (projects, open cards, schedules, run configurations, teams, what is based on it) blocks its delete and its move, with the list, never a cascade (`LibraryPlacesService`; a module adds its own source).

## Writing

- Every library write runs under `libraryLock`, whole or not at all over every file it touches (`writeFilesTogether`), and is checked by assembling the result before anything lands.
- A whole team whose split into agents, layers and differences would not read back as it was sent writes nothing (`TEAM_NOT_SPLIT`).
- A change says before it is approved which teams it reaches.
- Restoring a version never touches the "can be called" tick.

## Calls from a chat

- Any chat but a system one gets the call tools.
- An agent the lead or the user brings into a saved team's run joins that run only. The team's file is never written.

## The manager as a saved agent

- The command center's manager stays a plain chat (`Run.teamId` null), never a team of one: its tools, wakes and brief are bound to that.

## Files to share

- An exported file never carries an account folder, a commit address, a project id or a comment (`library-exchange.ts`).

## Migration 0009

- `teams/overlays/` and the project's old run columns stay after the migration: never delete them.
