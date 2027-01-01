---
description: Tasks, Initiatives, Scheduled and the project page in the renderer — one list over every project, typed text, queue figures, epics, drags
paths:
  - "apps/ui/src/renderer/tasks/**"
  - "apps/ui/src/renderer/projects/**"
  - "apps/ui/src/renderer/scheduled/**"
  - "apps/ui/src/renderer/kept-map*"
---
# Projects and the board

- Cards and queue are drawn only for the project they were read for.
- Never build the task page's fields from the saved card alone: edits in flight are re-applied over it (`useBoard.updateTask`).
- Edits the user is asked about before leaving (`useUnsavedEdits`) never go into a `KeptMap`: Reload Without Saving drops them.
- **Every project in one list** (user decision). Tasks, Initiatives and Scheduled share one project choice, All projects until the user picks one. The choice only narrows what is drawn: a card's key, folder, worker, queue, instructions, initiatives and blockers come from the card's own project. Opening a task or an initiative never changes it.
- Epics stand among the tasks of a view, in the group of their own status (user decision). Everything that counts or takes tasks reads `work`, without epics.
- A phone draws both views too (user decision): a finger that rests on a card carries it, any other one scrolls. While a card is carried the scrollers under it are `overflow: hidden`, not only prevented: iOS Safari takes a finger that trembled during the hold back for its own scrolling, whatever `touchmove` prevents.
- What a row says at its right edge is one word from one function (`rowStateOf`): never count or name a wait beside it. Waiting for another task outranks "Can't start".
- One `EpicAsk` stands on the epic's page, in the thread that asks and in the Inbox; never draw a second one.
- The New task dialog is hidden, not unmounted, so its reset on open also clears staged uploads.
- No caption line sits in a column (user decision).
