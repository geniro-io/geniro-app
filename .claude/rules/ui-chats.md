---
description: Chats page — where each concern has its one home, for every file of the page
paths:
  - "apps/ui/src/renderer/chats/**"
  - "apps/ui/src/renderer/run-settings*"
---
# Chats

- Every box that scrolls transcript rows takes `TRANSCRIPT_SCROLL_CLASS`. A row inside it must give way (`min-w-0`, `truncate`), never `shrink-0` text an agent wrote. A path is cut from its start (`PathText`); a command is only cut at its end.
- Never write a second chat surface: a conversation drawn elsewhere is `Chats` with `hosted`, and what it needs comes through `HostedThread`. The one exception is `call-conversation-dialog.tsx`, whose scope is a call.
- `Chats` stays mounted across nav switches: read settings at the moment a run is created (`currentRunSettings()`), never from cached state.
- Code that wants the transcript's rows reads through its blocks (`TranscriptBlocks`), never `scroller.children`, and passes over what is not drawn (`checkVisibility({ contentVisibilityAuto: true })`).
- Folds are remembered per thread (`thread-ui-memory.ts`), keyed by the row they belong to, never by an index. Only a press writes.
- Not per thread on purpose: the context readout's drill-downs and the builder palette.
