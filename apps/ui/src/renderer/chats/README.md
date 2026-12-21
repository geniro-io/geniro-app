# chats/

The chat screen: about 480 source files in one folder, held together by a naming scheme and by the rules named in `.claude/rules/ui-chats-*.md`. Where a task lives is in `docs/code-map.md`; this file is how one thread's data reaches the screen, so you know which layer a change belongs to.

## From socket to row

1. `../daemon-client.ts` receives the socket's `item` and run events; REST reads go through `../daemon-api.ts`.
2. `use-run-stream.ts` subscribes to them (`client.onItem`) for `use-chat-run.ts`, the thread's run (its rows, sending, stopping); `use-run-state.ts` reads what the run holds as a whole: open calls, cards, what it waits on.
3. `durable-transcript.ts` folds the rows into the blocks a thread draws, without the live text (`live-text*` lays that over it). `Chats.tsx` and `call-conversation-dialog.tsx` both call it, so they cannot fold the same rows differently.
4. `transcript-groups.ts` groups the rows by member and thread; `transcript-payload.ts` reads a row's payload defensively.
5. `transcript-item.tsx` and `transcript-row.tsx` draw one row; a row of a special kind is its own component (`call-block.tsx`, `subagent-block.tsx`, the `*-card.tsx` files, `shell-*`).
6. `Chats.tsx` wires all of it and the composer (`message-composer.tsx`, which sends through `follow-up-delivery.ts` and `use-message-queue.ts`).

## Reading the file names

- `use-*` is a hook; `*-payload.ts` parses one kind of transcript row's payload; `*-store.ts` is state outside React.
- A first word groups a concern: `run-*`, `thread-*`, `team-*`, `call-*`, `composer-*`, `review-*` (the Changes review), `stage-*`, `a2ui-*` (cards agents draw), `artifact-*`, `browser/` (the in-app browser pane).
- `Chats.tsx` is a hub: the rules for `chats/**` load when you touch it, but it also wires concerns they do not cover, so open the rules `apps/ui/AGENTS.md` lists under "Hub files" too.
- Specs sit beside their file; `Chats.spec.tsx` is the page-level net and by far the slowest spec of the UI suite.
