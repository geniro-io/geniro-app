---
description: Thread analysis — the analysis chat, its cards, member assessments, team analysis
paths:
  - "apps/daemon/src/v1/agents/**/*analys*"
  - "apps/daemon/src/v1/agents/**/recommendations-*"
  - "apps/daemon/src/v1/agents/**/run-snapshots*"
  - "apps/daemon/src/v1/agents/**/team-runs-fold*"
  - "apps/daemon/src/v1/agents/**/host-project-instructions*"
  - "apps/daemon/src/v1/teams/**/*analys*"
  - "apps/daemon/src/v1/teams/**/*instruction-sizes*"
  - "apps/daemon/src/v1/teams/**/fresh-session-base*"
  - "apps/daemon/src/v1/agents/**/repo-instruction-files*"
  - "apps/daemon/src/v1/teams/**/team-change*"
  - "apps/daemon/src/v1/teams/**/team-edits*"
  - "apps/daemon/src/v1/teams/**/team-instruction-review*"
  - "apps/daemon/src/v1/teams/**/team-text-fields*"
  - "apps/daemon/src/v1/teams/**/card-edits*"
  - "apps/daemon/src/v1/agents/**/english-text*"
  - "apps/daemon/src/v1/mcp/tools/read-analyzed-thread/**"
  - "apps/daemon/src/v1/mcp/tools/*-recommendations/**"
  - "apps/daemon/src/v1/mcp/tools/save-*/**"
  - "apps/daemon/src/v1/agents/**/knowledge-items*"
  - "apps/daemon/src/v1/agents/**/project-instructions*"
  - "apps/daemon/src/v1/agents/**/team-builder*"
  - "apps/daemon/src/v1/teams/**/team-proposal*"
  - "apps/daemon/src/v1/stats/**/recommendation-*"
  - "apps/daemon/src/v1/stats/**/team-spend-fold*"
  - "apps/daemon/src/v1/system-analysis/**"
---
# Thread analysis

"Analyze thread" (`ThreadAnalysisService`), a team's Analyze & improve (`TeamAnalysisService`), the builder chat's own analysis, and Settings → System analysis share one reader, one card and one Apply.

## The analysis chat

- An ordinary chat whose `analysisSourceRunId` / `analysisSourceSeq` (or `analysisTeamSlug` / `analysisRuns`) name what it reads and the seq its reads stop at. Every "is this an analysis" check on a row is `utils/analysed-runs.ts` `isAnalysisRun`. Its method is `taskInstructions`, never a plugin skill at run time; its approval defaults to `ANALYSIS_DEFAULT_APPROVAL`, never `CHAT_DEFAULT_APPROVAL`.
- It is a system chat: listed only with `includeSystem`, never in `list_threads` or the command center. It is created under the project of the thread it reads (a team analysis: the one project its runs share, else explicitly none), whatever folder it runs in, so its memory writes and instructions follow it.
- A start replaces only the analyses that existed BEFORE it, and only AFTER the new one has its brief, so a failed start keeps the old one. A thread's analysis is deleted with its source; a team's with the team, never with one of its runs, and earlier ones stay as its history (user decision). What a stop or a failed delete missed is swept at boot (`sweepOrphans`).
- An archived source is read exactly like a live one (user decision); a deleted run is not read.
- Its tools are registered per turn by `AnalysisBroker` and carry the source and snapshot, so no tool takes a run id from the model unchecked.
- **Builder chats** (`Run.editsTeamSlug`) get the same reader and card over the team's newest runs, archived ones included (user decision), except that a selected item goes on ONE `propose_team` card, never a save. Known limit: the builder runs in the library directory.
- **Team analysis** reads the runs the daemon chose from the period, archived ones included (user decision), never a client's list; the count the dialog shows is the set an analysis would read. It never runs in the library directory, which would put an agent reading untrusted run output beside every team file. Any other run of the same team can be opened by `runId` (user decision), held to the daemon's slug.

## `read_analyzed_thread`

- Secrets are masked before any cut, images collapsed, and every answer leads with `HISTORY_RESULT_PREFACE`. Pages stay under codex's tool-result cut; each names what it holds in `pageKind`, set by the producer, never guessed from the shape.
- Every call has ONE budget from the tool call's start (`withReadBudget`, `budgetedReads`): no read starts past it, a wait ends at it, a late value is dropped, and what was not read is named, never shown as zero or as "no events". GitHub is asked beside the fold, never after it.
- Timing comes from `ThreadTimelineService`, the waterfall's uncapped fold, so the card and the waterfall agree. A stretch that ended failed or cancelled with no CLI duration is `unconfirmed`, neither busy nor idle. Whether the source was working at the snapshot is recorded at the start, so one snapshot always folds the same.
- `view=failures` and `view=userMessages` answer across every run read, in a few calls, so an analysis never pages every span of every thread. Every call is counted; only examples are capped. Failures are grouped by tool, signature and cause (`utils/failure-groups.ts`); a retry shows dropped and added input KEYS only, never values.
- `view=failures` reads each run's tool calls alone (`ThreadTimelineService.toolSpans`, never the turn fold) and holds its failed calls per snapshot, which never changes. Past the call's time it answers the runs read, lists `threadsNotRead` and `next: {cursor: 0}`; a read still going goes on outside the call's budget, so the next call finds it done. A later page's `cursor` names the listing it was cut from (`listingOf`): another listing, or a deleted thread, answers `RUNS_CHANGED`, and a check past the call's time answers an empty page with the same cursor.
- Figures a CLI did not report stay null. `view=runs` states the whole population beside the sample; `view=spend` and `view=history` cover every run the ledgers kept, deleted ones included; `view=spend` names a folder in no project by its last segment only, since those runs can be work the analysis was never started on. The stats module's readings are handed in by the tool, since `v1/agents` may not import `v1/stats`.
- `view=team` sizes each member's always-on block and shows what a fresh session started with (`FreshSessionBaseService`), from the CLI's own breakdown stored once when the session opens (user decision: no estimate, no second probe); what is not measured is listed as not measured, never zero.
- Pull requests after done (`PullRequestAfterDoneService`): only pull requests the run itself named, dated by check suites and Actions runs, never by a commit's own date. The done mark is the first outcome the run recorded for it (`record_outcome`), never a heading in a message: a team's own words for "done" are not the app's (user decision 2027-01-01).

## The card (`report_recommendations`)

- One refusal names every problem from every check, since each re-send regenerates the whole text. A refused card stays in the turn's sink and `patch` re-runs every check on the result; nothing the agent sent is rounded, cut or rewritten.
- Every proposal goes on the card (user decision), an unsure one with a low `confidence`; a weak instruction-quality mark carries the item that fixes it; a hotspot no item can reach says why. A skipped item may come back only while the user's note does not rule it out.
- Evidence must exist at or below the snapshot of a run this analysis has read. Every item has one `territory` and an `impact`; the card's timing and team figures are measured by the daemon, never taken from the agent, and an incomplete set says so.
- Ids are prefixed by target and the prefix must match: `W-` team, `R-` repo, `U-` user file, `M-` memory, `P-` project, `O-` overlay, `K-` knowledge, `X-` external, `G-` geniro.
- A thread analysis must address each failed call of geniro's own tools it did not make good, or say why nothing is left (`utils/analysis-tool-first.ts`; user decision: refuse, with escape hatches, rather than warn). It answers in `toolFailuresLeft`, naming the item that fixes the tool (`filed`), and one such entry, or one `no_tool_project`, answers for every failed call of that tool: a long thread has more of them than a card may list; an item's text is never searched for the tool's name.
- **Where a fix belongs** (user decision) is written once in `agents/utils/instruction-policy.ts` and carried by every guide that recommends changes: name the cause first; a tool mistake is fixed at the tool, never by a rule in a role, project, memory or lesson; a judgement becomes one portable principle for the smallest audience.
- **Member assessments**: a team card marks every member that took a turn, with evidence and a verdict naming the items that carry it out (`checkMembers`). Filed teardown-exempt with the judge. Never drop or reuse the old `user_verdict*` columns in a migration.
- **External items** name a local project's folder; no repository is named in code (user decision). The analysis never edits that repository itself; when no local project holds it, no item is filed and the fix is named in the reply. Applied means a board card was filed in that project's quiet column, not that the fix is done.
- A `user` item's path is an adapter fact (`AdapterConfig.userInstructions`); never spell a path in the guide.

## Team text

- Every team analysis reviews the team's instruction text (user decision), through `view=instructions`: duplicates, wordy, stale, contradicting or misaddressed text. Never shorten for a number, merge away an exception, or move text out to Knowledge or a project unasked. A match is a lead to check against audience and exceptions.
- A team item carries `edits`, never `change`: the daemon tries them on the library's copy before the card stands and words `change` itself. An item with a `finding` quotes the text word for word. A contradiction carries `options`, and Apply is refused until the user picked one.
- Text written into a team is English (user decision), whatever the reply language (`agents/utils/english-text.ts`).
- The size of several ticked items is measured on one copy with all of them made, never summed. A card without `instructionReview.checked` is refused.

## Apply

- Apply is a user message carrying the selected items in full, refused while a turn runs and for a card already applied; Keep as report marks every item skipped and starts no turn. Every permit reader takes the newest Apply that is not a report.
- `save_team_change` writes only `W-` ids (the team) or, with `overlay`, `O-` ids (their own project's overlay, at the hash it quotes) in the NEWEST Apply, their edits taken from the card, as one atomic save after a backup; text changed since the card is refused `CHANGED_UNDER_CARD`. It takes EDITS, never the whole team back. A `path` walks own keys only and refuses `__proto__`, `constructor` and `prototype`: the model writes it. It is not auto-approved: outside `auto` the user confirms the write as well as the Apply; only in a builder chat, where it is a dry run, is it.
- `save_project_instructions` writes only the instruction blocks, never the description, at the quoted revision. With `ids` it needs them in the newest Apply, each filed on that card about this very project, and the project must be one the analysed runs belong to; without, it is a change the user asked for in words, to any project. It always parks on a card showing the hunks, and only the card's Apply writes.
- Knowledge items: `knowledge_save` with `item` carries out only an id selected in the NEWEST Apply; the daemon reads the text from the card, and pressing Apply is the review (user decision), so it is written live and approved; a read-only store refuses.
- **Moves are two linked items** (`movesWith`), ticked together or refused `MOVE_SPLIT`, and ordered so the text is never in neither place: the document or the adding half is written first, and the removing half is refused until the text itself stands in its new home. A mark or a log row alone proves no text. Two exceptions: retiring a document reads only its partner's applied mark, and moves out of `R-` and `U-` files are held by the guide alone.
- The mark that completes an Apply tells the agent to call `record_outcome`.

## Ledgers

- `team_change_log` gets one entry per library write geniro makes on someone's say-so, AFTER the file is written; a failed log write never refuses the save. An editor save is not logged.
- `team_recommendations` copies every card, Apply and mark of a team or system analysis or a builder chat off the bus with a boot sweep: the only lasting record once a chat is deleted (a thread analysis files only its member assessments). A card is filed once, the first selection stands, and a mark is replaced only by one from a later row. An item never decided stays unanswered, so the guide files it again when the runs still call for it.

## System analysis (`v1/system-analysis`)

- Created only from Settings → System analysis, on the Mac or a paired device (user decision); `analysisPurpose = 'system'`, its threads pinned and its digest frozen. Lessons reflections stay out of every listing.
- The digest (`SystemDigestService`) reads ledgers first and payloads only of the best candidates, never a tool row or any message: what the user disagreed with is what agents flagged. Geniro's own threads and the user's are ranked apart, and a full group never takes the other's slot. Its transcript reads run off the event loop, never on the daemon's connection. A scope request waits at most `SYSTEM_SCOPE_WAIT_MS` and then answers `scope: null` with a `readingId`; the reading goes on, and a request naming it gets its result, so no wait outlasts the phone gateway's window. Only geniro's own tool failures have their error text read. Counts of failed calls and `geniroIncidents` (by primary cause) are different measures: a refusal inside a script is two failed calls and one incident.
- New digest fields are optional on the wire so an older frozen digest still reads. Aggregate counts and bounded examples only, no private text copied in.
- It proposes only `geniro`, `user` and `memory` items; a `G-` item may name a tool subject from the frozen digest, its figures copied by the daemon, and `remove` only for a removable one.
- Its Apply is its own route (`SystemAnalysisApplyService`, no model turn for `G-` items): cards go to the picked project's quiet column, keyed by `sourceRef`, so a second press reuses them; when every picked item failed to file, no Apply is recorded and the card stays open. Each start, and each failed start with its reason, is written into the analysis chat; no manager is woken.