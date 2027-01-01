---
description: Thread analysis — the analysis chat, its cards, member assessments, team analysis
paths:
  - "apps/daemon/src/v1/agents/**/*analys*"
  - "apps/daemon/src/v1/agents/**/recommendations-*"
  - "apps/daemon/src/v1/agents/**/run-snapshots*"
  - "apps/daemon/src/v1/agents/**/team-runs-fold*"
  - "apps/daemon/src/v1/agents/**/repo-instruction-files*"
  - "apps/daemon/src/v1/agents/**/english-text*"
  - "apps/daemon/src/v1/agents/**/knowledge-items*"
  - "apps/daemon/src/v1/teams/**/*analys*"
  - "apps/daemon/src/v1/teams/**/*instruction-sizes*"
  - "apps/daemon/src/v1/teams/**/fresh-session-base*"
  - "apps/daemon/src/v1/teams/**/team-change*"
  - "apps/daemon/src/v1/teams/**/team-edits*"
  - "apps/daemon/src/v1/teams/**/team-instruction-review*"
  - "apps/daemon/src/v1/teams/**/team-text-fields*"
  - "apps/daemon/src/v1/teams/**/card-edits*"
  - "apps/daemon/src/v1/mcp/tools/read-analyzed-thread/**"
  - "apps/daemon/src/v1/mcp/tools/*-recommendations/**"
  - "apps/daemon/src/v1/mcp/tools/save-team-change/**"
  - "apps/daemon/src/v1/stats/**/recommendation-*"
  - "apps/daemon/src/v1/stats/**/team-spend-fold*"
  - "apps/daemon/src/v1/system-analysis/**"
  - "apps/daemon/src/v1/agents/utils/instruction-policy*"
  - "apps/daemon/src/v1/mcp/tools/save-project-instructions/**"
  - "apps/daemon/src/v1/agents/**/project-instructions*"
  - "apps/daemon/src/v1/agents/**/host-project-instructions*"
  - "apps/daemon/src/v1/agents/**/team-builder*"
---
# Thread analysis

"Analyze thread" (`ThreadAnalysisService`), a team's Analyze & improve (`TeamAnalysisService`), the builder chat's own analysis, and Settings → System analysis share one reader, one card and one Apply.

## The analysis chat

- Every "is this an analysis" check on a row is `utils/analysed-runs.ts` `isAnalysisRun`. An analysis's method is `taskInstructions`, never a plugin skill at run time.
- A team's analysis is deleted with the team, never with one of its runs, and earlier ones stay as its history (user decision).
- An archived source is read exactly like a live one (user decision).
- **Builder chats** (`Run.editsTeamSlug`) get the same reader and card over the team's newest runs, archived ones included (user decision). Known limit: the builder runs in the library directory.
- **Team analysis** reads the runs the daemon chose from the period, archived ones included (user decision). A team analysis never runs in the library directory, which would put an agent reading untrusted run output beside every team file. It can open any other run of the same team by `runId` (user decision).

## `read_analyzed_thread`

- Pages of `read_analyzed_thread` stay under codex's tool-result cut.
- The stats module's readings are handed in by the tool, since `v1/agents` may not import `v1/stats`.
- What a fresh session started with comes from the CLI's own breakdown, stored once when the session opens (user decision: no estimate, no second probe); what is not measured is listed as not measured, never zero.

## The card (`report_recommendations`)

- Every proposal goes on the card (user decision), an unsure one with a low `confidence`. A skipped item may come back only while the user's note does not rule it out.
- A thread analysis must address each failed call of geniro's own tools it did not make good, or say why nothing is left (user decision: refuse, with escape hatches, rather than warn). It answers in `toolFailuresLeft`; an item's text is never searched for the tool's name.
- When a pull request was done is the first outcome the run recorded for it, never a heading in a message: a team's own words for "done" are not the app's (user decision).
- **Where a fix belongs** (user decision) is written once in `agents/utils/instruction-policy.ts` and carried by every guide that recommends changes: name the cause first; a tool mistake is fixed at the tool, never by a rule in a role, project, memory or lesson; a judgement becomes one portable principle for the smallest audience.
- Member assessments are filed teardown-exempt, with the judge. Never drop or reuse the old `user_verdict*` columns in a migration.
- **External items**: no repository is named in code (user decision). The analysis never edits the repository of an external item itself.
- A `user` item's path is an adapter fact (`AdapterConfig.userInstructions`); never spell a path in the guide.

## Team text

- Every team analysis reviews the team's instruction text (user decision), through `view=instructions`: duplicates, wordy, stale, contradicting or misaddressed text. The review never shortens for a number, merges away an exception, or moves text out to Knowledge or a project unasked.
- Text written into a team is English (user decision), whatever the reply language.
- The size of several ticked items is measured on one copy with all of them made, never summed.

## Apply

- `save_team_change` is auto-approved only in a builder chat, where it is a dry run; elsewhere, outside `auto`, the user confirms the write as well as the Apply.
- `save_project_instructions` always parks on a card showing the hunks, and only the card's Apply writes.
- Pressing Apply on a knowledge item is the review (user decision), so the document is written live and approved.
- Known limit of a move's order (the text first stands in its new home, then leaves the old one): moves out of `R-` and `U-` files are held by the guide alone.

## System analysis (`v1/system-analysis`)

- Created only from Settings → System analysis, on the Mac or a paired device (user decision).
- New digest fields are optional on the wire so an older frozen digest still reads. The digest holds aggregate counts and bounded examples only, no private text copied in.
- What the user disagreed with is what agents flagged, never read from a tool row or a message.
