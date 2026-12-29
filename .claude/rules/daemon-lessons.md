---
description: Lessons — reflection runs, the segments runner, proposals, the lessons check and its spend
paths:
  - 'apps/daemon/src/v1/lessons/**'
  - 'apps/daemon/src/v1/agents/**/host-analysis*'
  - 'apps/daemon/src/v1/mcp/tools/propose-lessons/**'
  - 'apps/daemon/src/v1/mcp/tools/check-lessons/**'
  - 'apps/daemon/src/v1/mcp/tools/hidden-lessons-gate*'
---

# Lessons

`v1/lessons`: automatic on archive, plus Save lessons now. A reflection is a thread analysis with `Run.analysisPurpose = 'lessons'`, its second-model check `'lessons_check'`. Both share the analysis machinery but never replace, hide or are read as the user's own review (`listReviewAnalysesOf`).

## When a reflection runs

- Archiving a thread closes its stretch and queues it only when it holds a learning signal (`utils/lesson-signals.fold.ts`, model-free) and reflections are on: the app's mode, then the team's, then the project's; the app's `off` wins. Nothing else closes a stretch (user decision). A thread has at most one queued stretch (a later close extends it) and one reflection at a time; Save lessons now takes the queued stretch over, so nothing is read and billed twice. An analysis, builder or project chat is never reflected on.
- The archive dialog's own choice (`?lessons=reflect|skip`) beats the settings for that archive, handed over before the archive lands and dropped when it fails. `skip` marks the stretch skipped, a queued one of that thread included, and moves the thread's watermark past it in one transaction, so nothing reflects on it later.
- `LessonAutoRunner` starts nothing before the lessons settings arrive, runs one queued segment at a time under a lease and never reads the settings again. A lease that runs out cancels that hidden chat first, then counts a failed attempt. A reflection that ended cleanly without filing is asked once in the same chat to file; any other ending without it, or a second miss, is a failed attempt; past the attempts it is `failed` with its reason. No spend limit (user decision). A delete takes no lessons.
- It runs as the press says, else the configured reflector, else as the source thread ran. Nothing falls back to another CLI or account.

## The hidden chat

- No shell and no write tools: `ask` approval, `readOnly` turns with each adapter stripping its own CLI's tools, and every request the rules do not approve refused at once with no card. Never `plan`: claude then runs Sonnet whatever `--model` says.
- geniro lists it only the tools in `hidden-lessons-gate.ts`: every tool schema rides the prompt each reflection writes to the cache, about 90% of its cost. A call is not held to that list, so a hidden lessons chat is also refused at the call: `memory_save`, `memory_forget` and `memory_feedback` (`MemoryService.isReflection`), and the recommendation and team tools (`canReview`).
- The guide shows `propose_lessons` as a script from `PROPOSE_LESSONS_EXAMPLE`, the one example the tool's description shows too.

## Filing (`LessonFilingService`)

- The whole call is refused with every problem named; nothing partial. Evidence must lie inside the stretch and every quote be found. Zero lessons end the segment `empty`.
- Destination and cause rules are shared in `agents/utils/instruction-policy.ts`: a tool mistake is no lesson, and a rule the agents had and broke is `broken_again`, never a second entry. An absent destination never implies Global.
- A memory lesson is filed at once as an AGENT write (user decision): near-duplicate check, the review setting, out of the index until approved or promoted. `refines` and `broken_again` apply to the named entry only while it is active, seen by the thread, inside the lesson's own scope, and the user does not review agent writes. All of it is checked inside the serialized write, together with that the new text is no near duplicate of another entry and, for `broken_again`, that the entry is not in the index yet; anything else leaves the lesson waiting. Undo puts the old text back only while the entry is still at that rev.
- A lesson that may overlap an instruction or a knowledge heading the thread had (`reviewReason`) always waits for the user, also after a restart. Lessons left waiting with `refines` or `broken_again` are applied when the user's memory settings arrive, never before.
- A lesson for instructions or knowledge waits for Save, which re-reads the destination: project blocks by revision, a team by hash and backup, a project's own team by its hash, a document inside its exact place. Never change an unrelated document or widen the audience to work around a refusal.
- The check holds proposals `checking` and takes one verdict per lesson, refused whole when incomplete; one that ends without verdicts, or whose thread is deleted, leaves them waiting for the user.

## The user's decisions

- Open to paired devices. Update rule and Move up refuse an entry outside the scope the lesson aims at (`entryInTargetPlace`, the test auto-apply makes too), and the wire says so before the press.
- Edit refuses with `LESSON_ENTRY_CHANGED` once the entry no longer holds the lesson's text: the form shows the lesson, so its save would undo what stands there. An entry approved or forgotten in the memory itself settles its lesson's outcome too.
- Each decision writes a `lesson_outcome` row, the newest per proposal winning. Lists and counts are folded over every row, never a page.

## The queue

An attempt that met the account's usage limit leaves its stretch queued with `leaseUntil` ahead (`LESSON_LIMIT_WAITS_MS`), and the runner passes over it until then; any other failed attempt may run again at once. "Save lessons now" does not wait.

## Spend

A reflection's turns carry `purpose: 'lessons'`, a check's `'lessons_check'`. A run with no reported cost is unpriced, never $0; the archive dialog shows medians of past segments, never the token formula. Every `lessons_changed` is also a `background_jobs_changed`.
