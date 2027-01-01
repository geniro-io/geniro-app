---
description: Chats page — calls, instances and delegates, the agents a chat called, system chats (analyses, builder and project chats), the run waterfall
paths:
  - "apps/ui/src/renderer/chats/call-*"
  - "apps/ui/src/renderer/chats/pending-agent-calls*"
  - "apps/ui/src/renderer/chats/agents-started-row*"
  - "apps/ui/src/renderer/chats/use-call-*"
  - "apps/ui/src/renderer/chats/use-recent-call-messages*"
  - "apps/ui/src/renderer/chats/working-agent*"
  - "apps/ui/src/renderer/chats/called-agents*"
  - "apps/ui/src/renderer/chats/working-card-parts*"
  - "apps/ui/src/renderer/chats/agents-tile*"
  - "apps/ui/src/renderer/chats/conversation-work*"
  - "apps/ui/src/renderer/chats/agent-instances*"
  - "apps/ui/src/renderer/chats/subagent-*"
  - "apps/ui/src/renderer/chats/use-delegate-pages*"
  - "apps/ui/src/renderer/chats/transcript-groups*"
  - "apps/ui/src/renderer/chats/durable-transcript*"
  - "apps/ui/src/renderer/chats/prompt-cache*"
  - "apps/ui/src/renderer/chats/tool-kind*"
  - "apps/ui/src/renderer/chats/agents-panel*"
  - "apps/ui/src/renderer/chats/system-chat*"
  - "apps/ui/src/renderer/chats/before-send-guards*"
  - "apps/ui/src/renderer/chats/use-followed-chat*"
  - "apps/ui/src/renderer/chats/analyze-thread-dialog*"
  - "apps/ui/src/renderer/chats/change-chat-dialog*"
  - "apps/ui/src/renderer/chats/use-change-chat*"
  - "apps/ui/src/renderer/chats/use-setup-model-settings*"
  - "apps/ui/src/renderer/chats/use-thread-analysis*"
  - "apps/ui/src/renderer/chats/hosted-chat-dock*"
  - "apps/ui/src/renderer/chats/run-waterfall*"
  - "apps/ui/src/renderer/chats/use-run-waterfall*"
  - "apps/ui/src/renderer/chats/screen/use-agent-roster*"
  - "apps/ui/src/renderer/chats/screen/use-call-reveal*"
---
# Chats — calls, system chats and the run waterfall

## Calls and instances

- A team run's agents come from the run's snapshot (`GET /v1/teams/runs/:runId/team`), never the library.
- Rows are filed by `callId`: never pool every instance's work into one list. A call continuing an earlier call's `thread` is the same instance; content whose call is not loaded becomes an inferred instance. A main conversation exists only when there is a `status` row with no `callId`; never infer one by counting turns.
- A call a callee made is drawn inside its caller's card, never in the run's own flow (`parentCallOf`, twin of the daemon's; `resolveCallChains`), and the parent is read from its own rows only.
- A call ends by the daemon's word (`withDaemonCallEndings`). A call waiting under the active-turn cap reads `queued`, never running.
- A title is the one the daemon serves (`startedCallTitle`); the renderer never writes one from the brief.
- A member working only in calls never opens a block of its own; the transcript's tail is the lead's.
- The lead's own turns are never drawn in a block, whatever has loaded or failed (user, 2027-01-01): who leads is read from the run's row (`leadMemberId`) first, never only from the team copy, whose read can be out or fail.
- A stopped call is the quiet Stopped line with who stopped it and its bill, never the red failure.
- A call an update or a restart cut off again (`wasCutOffAgain`) is said by its row alone: no ending card, and a wake for it is left out of the fold (`withQuietEndings`), though its caller is still given the report. A call that failed for a reason of its own keeps its card.
- Never time a wait from the agent's last row.
- The call-message queue is keyed by call block id, because call ids restart per pass. It retries only `CALL_MESSAGE_REFUSED`. A text the daemon refuses for good goes back into the box with its reason; any other failed send may have arrived, so it keeps its row and id and stops the queue there with Retry, and nothing promises a send until it is retried or removed. The queues are stored like the composer's (`queued-message-store.ts`, scope `calls`, `calls:<queueScope>` for a hosted surface), written before the POST goes out: after a reload a message that was ever posted and not confirmed (on its way, failed, or waiting to be retried) comes back `held` with Retry under the same id: only a press on it (Retry, Send now) sends it, never the drain another send starts; a text handed back to the box is stored too until the box that took it is emptied (a second one stays in the queue instead). Each change is applied to its call as stored at that moment and never writes this window's copy back, so what another window queued or delivered stays so; a deleted thread's queues go (`forgetRun`). As in the composer's queue, a pause ends with the queue it was set on, and a message that lost its pictures goes only on its own Send now (`goesByItself`). What is typed and not sent in that box is kept over a reload too (`call-draft.ts`, through the composer's draft store, scope `calls`, box `<runId>:<blockId>`). A `user` row is never the block's summary or result; the callee's last words stay under it in the whole conversation when they answer it, though they are the call's result (`resultIsReply`). Such words are said once on each surface: there as a message, on the card as the result.
- What is typed or attached to a callee is a draft per call held outside its row (`callDraftOf`): folding the row, leaving the thread or Escape never drops it. Files go through `useFileAttach`, as in the composer.
- The prompt-cache badge threshold is a twin of the daemon's `CACHE_EXPIRED` rule, pinned by a spec.

## What an agent is doing

- ONE reading, `AgentStanding` (`chats/agent-standing.ts`), in the words a thread says of itself, on every surface that shows an agent: call rows, the inspector, Called agents, the conversation dialog (user decision 2026-12-14). Never a second vocabulary.
- `callStanding` reads the callee's own rows first, else the daemon's (`withDaemonCallActivity`). It reads the callee's own thread, never a sub-agent's. A card over several conversations shows the one that says most.
- A call that returned with a command still running reads `1 command running`; a failed or stopped one stays so. A callee that works again after its call reads working again on the conversation's newest call card only.
- A working call offers Stop call in its message box, where a thread's own Stop stands, asked first (user decision 2026-12-18). A stalled call's strip has Resume, pressed at once, and the same Stop call, asked first too (`StopCallButton`).

## Surfaces (user decisions)

- The calls of a turn are rows of ONE card with no header, never a card per call. A row is one line: the face, the name, what it was asked, the state glyph and the call's time; words stand by the glyph only where they say more than working or done. In an ordinary chat it keeps a second line, part of the row's press: what the agent last said, then how its report begins (the daemon's `line`, the words of its row in the chat list), so a call that ends well moves nothing. A saved team's rows stay one line. The totals over every call stand at the foot when there are several (overlapping time counts once).
- Agents a chat started that have not begun are rows of the same card at the foot of its thread (`pending-agent-calls.tsx`), saying what they wait for, each with **Don’t start**. The "Started N agents" line above the calls quotes the user's request when no card was shown, one line a request.
- What the row does not say stands under it unopened only where the user acts on it: what the call waits for, why it failed or was stopped, a pool hand-off, a stalled call's buttons.
- Who works is said by the Agents chip at the end of the shelf (`working-agents-chip.tsx`: a face in its spinning ring and the count of live agents, user decision 2026-12-28) and in Details under Called agents. Both draw the same rows (`called-agents.tsx`), only once a member has been called, never for the lead alone. The header has no member faces.
- An opened row starts with its facts (`CallFacts`: who called, role, CLI and model, context, folder, task), then shows the brief, the callee's newest three steps (never a tool result or a delegate's row; folded once a result stands), the result or the failure's reason, nested calls, helpers, a message box and Show the whole conversation, whose dialog reads its own rows without moving the window (`use-call-pages.ts`).
- The dialog reads as a thread does: its transcript ends with the thread's own live row (`standingTail`, `withLiveConversation`: the words being written, else that the callee works or what it waits for) and follows its tail (`useFollowTail`), and its head then names the state alone. Over the message box one shelf holds what the conversation runs and its figures, so nothing moves when a command starts or ends.
- A work block draws the phone's layout in a narrow column too, by container query, never by a measurement in script: opt a `BlockShell` in with `fitsColumn` and write `compact:` / `roomy:` / `tight:` (variants in `global.css`).

## Delegates

- One order (`orderSubagentThreads`) and one row (`SubagentRow` / `SubagentFacts`) everywhere; a figure nothing measured is not drawn.
- A delegate's generic title is its id tail. `resultIsOwn` is decided structurally, never by matching a CLI's prose. A `SendMessage` is not a delegation.
- Shells listed in the panel are the main thread's only.
- Adjacent sub-agent cards of a turn are one Sub-agents block of rows (user decision; `groupSubagentRuns`, `SubagentActivityBlock`): any other entry breaks the run, each row keeps its own jump anchor, and the New messages line is drawn between rows. Inside a call row a sub-agent is a boxed row with no header.
- A sub-agent row's type is cut to a share of the block so its title never collapses; under a 720px block the plate keeps one figure.

## System chats

- An analysis, a team builder chat and a project chat open as ordinary chats, never popups or docks (user decision), told apart by `RunDto.systemKind`. Only the Chats screen passes `includeSystem`; they stand in one **System** section that takes no drop, and their rows never move into a group. The manager's chat is hosted in the Chats page (`ui-chats-layout.md` → _The manager on Chats_); lessons reflections are never listed. A system chat offers no Analyze or Reflect.
- Entry points go through `openSystemChat`. A thread's Analyze opens its analysis when it has one (brought back from the archive first), else the setup dialog. A team's analysis and Change with chat, when there are earlier ones, let the user continue or start new, and there an archived one comes back only by its own Restore. Start over asks first, starts the new chat, and only then deletes this one, never the team's or project's others. Header actions are one list, `systemChatActions`, for desktop and phone.
- A page whose file a system chat edits follows it (`useFollowedChat`) and registers a before-send guard (`BeforeSendGuardsContext`). Chats awaits that guard before EVERY turn it starts there (typed, queued, a button, an Apply, a Retry), so the agent reads what the page holds.

## Run waterfall

- Every span, its `seq` and the critical path come from the daemon's waterfall route, never folded from loaded `items`. `blocksCaller` (`run-waterfall-geometry.ts`) is a twin of the daemon's rule in `utils/thread-timeline.ts`: any call not `async` holds its caller.
- The view reads ONE state (zoom window, selected mark, focused agent). A turn's time counts where it overlaps the window, its money where it ended.
- A call links to the turn the daemon says answered it (`RunWaterfallTurn.callId`), overlap only for runs recorded before turns named their call.