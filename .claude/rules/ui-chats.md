---
description: Chats page — where each concern has its one home, for every file of the page
paths:
  - "apps/ui/src/renderer/chats/**"
  - "apps/ui/src/renderer/run-settings*"
---
# Chats

Never build a second home for one of these. The area's own rule loads with its files (`docs/code-map.md`).

- Every box that scrolls transcript rows takes `TRANSCRIPT_SCROLL_CLASS`. A row inside it must give way (`min-w-0`, `truncate`), never `shrink-0` text an agent wrote. A path is cut from its start (`PathText`); a command is only cut at its end.
- The live plane is a store (`live-text-store.ts`): a delta redraws its row (`useFreshLiveItem`), never the screen. The composer text is a store too (`composer-text.ts`), never state on `Chats`: typing must not re-render the screen.
- A conversation drawn elsewhere (the manager dock, a thread card's chat) is `Chats` with `hosted` (`chats/hosted-thread.ts`). Never write a second chat surface; what it needs comes through `HostedThread`. The one exception is `call-conversation-dialog.tsx`, whose scope is a call.
- `joinRun` / `leaveRun` live in `use-chat-run.ts`. A hosted screen ignores every other run's announce; the main screen applies one as a transition.
- `Chats` stays mounted across nav switches: read settings at the moment a run is created (`currentRunSettings()`, the one reader; main's starts use the same `runSettingsOf`), never from cached state.
- Anything that describes the whole thread, a call or an agent comes from the daemon, never from the loaded rows, which are a window (`daemon-stats.md` → _Whole-history figures_).
- Code that wants the transcript's rows reads through its blocks (`TranscriptBlocks`), never `scroller.children`, and passes over what is not drawn (`checkVisibility({ contentVisibilityAuto: true })`).
- Folds are remembered per thread (`thread-ui-memory.ts`), keyed by the row they belong to, never by an index. Only a press writes.
- Not per thread on purpose: the context readout's drill-downs and the builder palette.
