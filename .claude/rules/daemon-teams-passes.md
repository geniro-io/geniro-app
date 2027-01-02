---
description: Teams and passes — the team store, project differences, member health, the one lead, stage passes
paths:
  - "apps/daemon/src/v1/teams/**"
  - "apps/daemon/src/v1/agents/**/item-seq*"
  - "apps/daemon/src/v1/agents/services/agent-session.registry*"
---
# Teams and passes

## The library

- Teams written as node graphs are read through `teamFromWorkflow` wherever one is read (old files, run snapshots, recorded versions, standing cards, imports) and never rewritten in the database.

## What a project runs

- Stages take no project addendum (user decision).

## A pass

- `team-version` keeps its constant `mode: 'lead'`, or every recorded version changes its hash.
- The one line a caller sees about a callee is its label plus its public `role`, never its `instructions` or `character`.
- Every turn that answers a call carries `ANSWERING_A_CALL`, whether or not it can call. `ANSWERING_WITH_CALLS_OUT` in the "May call" block and the same words in `call_agent`'s description must agree: change both.
- The user's Stop ends every process the run keeps (`closeStoppedRun`): a kept one would go on under a run that reads stopped. A shutdown's cancel closes none.
- Team rows take seq from the shared `ItemSeqAllocator` (a kept process writes between passes).

## Restart continuation (user decisions)

- After a `self-update` or `restart`, and for a team run after a `quit` too, what the stop cut off is continued at the next boot.
- `RestartContinuationService.drain` clears each record before it continues it, or a second stop would send the work twice.
- The user's message is never re-sent as a row or a turn of its own. Unless the CLI's own store proves by id that the session holds it, the continuation note carries its text and pictures and says it was sent once: delivered at least once, never twice without telling the agent.
- A press on a card with a hidden field is never repeated: the note asks the agent to show the card again.
- After a `crash` or `unknown` stop nothing is resent without a choice: a team run is held through every later boot until the user continues or declines it. A Stop declines it. A chat is not continued after one, except a turn that only waited for a terminal (`daemon-sign-in.md`).
- Archived and cancelled runs are never continued. Nor is a run this profile did not start (`apps/daemon/AGENTS.md` → _Whose runs these are_).

## Changing a running team (`changeRunTeam`)

- A resumed claude or codex session keeps the instructions it started with, so the first resumed turn whose text differs opens with the new text (`changedInstructionsNote`).
