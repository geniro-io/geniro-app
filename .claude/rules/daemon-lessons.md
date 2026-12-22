---
description: Lessons — reflection runs, the segments runner, proposals, the lessons check and its spend
paths:
  - "apps/daemon/src/v1/lessons/**"
  - "apps/daemon/src/v1/agents/**/host-analysis*"
  - "apps/daemon/src/v1/mcp/tools/propose-lessons/**"
  - "apps/daemon/src/v1/mcp/tools/check-lessons/**"
  - "apps/daemon/src/v1/mcp/tools/hidden-lessons-gate*"
---
# Lessons

`v1/lessons`: automatic on archive, plus Reflect now. A reflection is a thread analysis with `Run.analysisPurpose = 'lessons'`, its second-model check `'lessons_check'`. Both share the analysis machinery but never replace, hide or are read as the user's own review (`listReviewAnalysesOf`).

## When a reflection runs

- Archiving a thread closes its stretch and queues it only when it holds a learning signal (`utils/lesson-signals.fold.ts`, model-free) and reflections are on: the app's mode, then the team's, then the project's; the app's `off` wins. Nothing else closes a stretch (user decision).
- The archive dialog's own choice (`?lessons=reflect|skip`) beats the settings for that archive, handed over before the archive lands and dropped when it fails.
- `LessonAutoRunner` runs one queued segment at a time under a lease and never reads the settings again. A reflection that settles without filing is a failed attempt; past the attempts it is `failed` with its reason. No spend limit (user decision). A delete takes no lessons.
- It runs as the press says, else the configured reflector, else as the source thread ran. Nothing falls back to another CLI or account.

## The hidden chat

- No shell and no write tools: `ask` approval, `readOnly` turns with each adapter stripping its own CLI's tools, and every request the rules do not approve refused at once with no card. Never `plan`: claude then runs Sonnet whatever `--model` says.
- geniro lists it only the tools in `hidden-lessons-gate.ts`: every tool schema rides the prompt each reflection writes to the cache, about 90% of its cost.
- The guide shows `propose_lessons` as a script from `PROPOSE_LESSONS_EXAMPLE`, the one example the tool's description shows too.

## Filing (`LessonFilingService`)

- The whole call is refused with every problem named; nothing partial. Evidence must lie inside the stretch and every quote be found. Zero lessons end the segment `empty`.
- Destination and cause rules are shared in `agents/utils/instruction-policy.ts`: a tool mistake is no lesson, and a rule the agents had and broke is `broken_again`, never a second entry. An absent destination never implies Global.
- A memory lesson is filed at once as an AGENT write (user decision): near-duplicate check, the review setting, out of the index until approved or promoted. `refines` and `broken_again` apply to the named entry only while it is active, seen by the thread, inside the lesson's own scope, and the user does not review agent writes; Undo puts the old text back only while the entry is still at that rev.
- A lesson for instructions or knowledge waits for Save, which re-reads the destination: project blocks by revision, a team by hash and backup, an overlay only for the active default team, a document inside its exact place. Never change an unrelated document or widen the audience to work around a refusal.
- The check holds proposals `checking` and takes one verdict per lesson, refused whole when incomplete; one that ends without verdicts leaves them waiting for the user.

## The user's decisions

- Open to paired devices. Update rule and Move up refuse an entry outside the scope the lesson aims at (`entryInTargetPlace`, the test auto-apply makes too), and the wire says so before the press.
- Each decision writes a `lesson_outcome` row, the newest per proposal winning. Lists and counts are folded over every row, never a page.

## Spend

A reflection's turns carry `purpose: 'lessons'`, a check's `'lessons_check'`. A run with no reported cost is unpriced, never $0; the archive dialog shows medians of past segments, never the token formula. Every `lessons_changed` is also a `background_jobs_changed`.
