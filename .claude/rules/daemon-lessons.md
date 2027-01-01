---
description: Lessons — reflection runs, the segments runner, proposals, the lessons check and its spend; background requests an account stops
paths:
  - "apps/daemon/src/v1/lessons/**"
  - "apps/daemon/src/v1/background-jobs/**"
  - "apps/daemon/src/v1/agents/**/host-analysis*"
  - "apps/daemon/src/v1/mcp/tools/propose-lessons/**"
  - "apps/daemon/src/v1/mcp/tools/check-lessons/**"
  - "apps/daemon/src/v1/mcp/tools/hidden-lessons-gate*"
---
# Lessons

`v1/lessons`: automatic on archive, plus Save lessons now. A reflection is a thread analysis with `Run.analysisPurpose = 'lessons'`, its second-model check `'lessons_check'`. Both share the analysis machinery but never replace, hide or are read as the user's own review (`listReviewAnalysesOf`).

## When a reflection runs

- Archiving a thread closes its stretch and queues it only when it holds a learning signal (`utils/lesson-signals.fold.ts`, model-free: rows and fields only; a correction is a `disagreement` the agent flagged with `flag_issue`, never read off a message's words; it points at the user's newest message before the flag, since a flag carries whatever row was newest when it was raised) and reflections are on: the app's mode, then the team's, then the project's; the app's `off` wins. Nothing else closes a stretch (user decision). A thread has at most one queued stretch (a later close extends it) and one reflection at a time; Save lessons now takes the queued stretch over, so nothing is read and billed twice. An analysis, builder or project chat is never reflected on.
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

A reflection or check its account refused, for a usage limit or a lapsed sign-in, waits with `waitsFor` and spends no attempt (user decision 2026-12-31): until the reset the CLI named, an hour at a time when it named none, or until the account is signed in. A login counts as back only when it has worked since the refusal (`isBack`): a CLI can call an expired one signed in, and that alone starts nothing but one more try an hour. The runner passes over it meanwhile. Changing **Who reads them** or **Second check** frees what waits for that work at once, a pick refused before included; with the check off its lessons go to the user. Any other failed attempt may run again at once and counts. "Save lessons now" does not wait.

## What an account stops (`v1/background-jobs`)

- `BackgroundAccountsService` is the one reading of whether an account answers background requests: the refusals they met and the plan figures already known. It starts no CLI to find out. Accounts are told apart by `accountIdOf`, never by a folder's spelling.
- The list groups what waits by account (`holds`), lessons, their checks and suggested replies written by one model for every chat; nothing else is grouped anywhere. A stand-in hides no hold: what still waits for the account is named, also when the account stands in for itself. A hold whose reset has passed or whose account is signed in again is no hold.
- Nothing changes an account but the user's press (`POST /v1/background-jobs/run`). It moves the ticked jobs, and with `later` keeps a stand-in: every later background request of the held account runs on the picked one until the limit resets or the account is signed in, across restarts, then on its own again. A request keeps its own model on another account of the same CLI. Another CLI, or another model on the same account, stands in for lessons alone; the same account with the model it refused is no stand-in.
- Suggested replies written by the chat's own model never follow a stand-in: the text must not reach an account the thread did not run on. A reflection set to **Same as the chat** does, because the user pressed for it.
- An account picked as a stand-in runs itself: its own stand-in ends, so two never point at each other.
- A folder's own config pin does not hold a request the user moved: it runs outside that folder.

## Spend

A reflection's turns carry `purpose: 'lessons'`, a check's `'lessons_check'`. A run with no reported cost is unpriced, never $0; the archive dialog shows medians of past segments, never the token formula. Every `lessons_changed` is also a `background_jobs_changed`.