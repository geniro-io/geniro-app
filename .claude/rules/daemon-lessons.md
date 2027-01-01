---
description: Lessons — reflection runs, the segments runner, proposals, the lessons check and its spend; background requests an account stops
paths:
  - "apps/daemon/src/v1/lessons/**"
  - "apps/daemon/src/v1/background-jobs/**"
  - "apps/daemon/src/v1/agents/**/host-analysis*"
  - "apps/daemon/src/v1/mcp/tools/propose-lessons/**"
  - "apps/daemon/src/v1/mcp/tools/check-lessons/**"
  - "apps/daemon/src/v1/mcp/tools/hidden-lessons-gate*"
  - "apps/daemon/src/v1/agents/services/analysis.broker*"
---
# Lessons

`v1/lessons`: a hidden reflection reads a thread and files what it taught, automatically on archive or on Save lessons now. A reflection is a thread analysis with `Run.analysisPurpose = 'lessons'`, its second-model check `'lessons_check'`; neither may replace, hide or be read as the user's own review (`listReviewAnalysesOf`).

## When a reflection runs

- Nothing but archiving a thread closes its stretch for a reflection by itself (user decision).
- A learning signal is read from rows and fields only, without a model: a correction is a `disagreement` the agent flagged, never read off a message's words.
- Reflections have no spend limit (user decision).
- A reflection never falls back to another CLI or account by itself.

## The hidden chat

- No shell and no write tools: `ask` approval, `readOnly` turns with each adapter stripping its own CLI's tools, and every other request refused at once with no card. Never `plan` mode: claude then runs Sonnet whatever `--model` says.
- The list in `hidden-lessons-gate.ts` hides a tool from a hidden lessons chat and refuses no call, so what the chat must not do is refused at the call too: memory writes and marks (`MemoryService.isReflection`), the recommendation and team tools (`canReview`).

## Filing (`LessonFilingService`)

- A memory lesson is filed at once as an AGENT write (user decision), so the memory's own review setting and index rules hold for it.
- Never change an unrelated document or widen a lesson's audience to work around a refused save.

## The user's decisions

- The decisions on a lesson are open to paired devices.

## The queue

A reflection or check its account refused, for a usage limit or a lapsed sign-in, waits and spends no attempt (user decision). A login counts as back only when it has worked since the refusal (`isBack`): a CLI can call an expired one signed in. "Save lessons now" does not wait for the account.

## What an account stops (`v1/background-jobs`)

- `BackgroundAccountsService` starts no CLI to find out whether an account answers. Accounts are told apart by `accountIdOf`, never by a folder's spelling.
- Nothing but the user's press (`POST /v1/background-jobs/run`) moves background work to another account. A request keeps its own model on another account of the same CLI. Another CLI, or another model on the same account, stands in for lessons alone.
- Suggested replies written by the chat's own model never follow a stand-in: the text must not reach an account the thread did not run on. A reflection set to **Same as the chat** does follow it, because the user pressed for it.
- A folder's own config pin does not hold a request the user moved: it runs outside that folder.
