---
description: Team call runtime — call tokens, the call broker, the agent pool and cooldowns, call-tool admission
paths:
  - "apps/daemon/src/v1/teams/**/call-broker*"
  - "apps/daemon/src/v1/teams/**/team-executor*"
  - "apps/daemon/src/v1/teams/**/pool-cooldowns*"
  - "apps/daemon/src/v1/teams/**/agent-pool*"
  - "apps/daemon/src/v1/teams/**/turn-semaphore*"
  - "apps/daemon/src/v1/teams/**/callee-*"
  - "apps/daemon/src/v1/teams/**/caller-key*"
  - "apps/daemon/src/v1/teams/**/open-call-work*"
  - "apps/daemon/src/v1/teams/teams.types*"
  - "apps/daemon/src/auth/call-token*"
  - "apps/daemon/src/v1/agents/**/call-seed*"
  - "apps/daemon/src/v1/mcp/tools/*-agent/**"
  - "apps/daemon/src/v1/mcp/tools/list-agent-threads/**"
---
# Team call runtime

A caller is a conversation, not a member: everything the broker keys uses `callerKey(nodeId, conversationId)`. Never wake a node in a fresh process with no session.

## Starting a call

- The call token reaches a CLI in an HTTP header in `session/new` (ACP) or thread config (codex), claude's in its 0600 `--mcp-config` file. Never argv, never a file in the worktree.
- Admission is "has another member to call" on a CLI whose call tools need no trust probe. Do not reintroduce a cursor trust probe, a `.cursor/mcp.json` merge or a `cursorCalls` capability. No cap on a run's total calls (depth cap only).
- `calleesOf` is read live per call, so a run-only team change refills it in place (`liveRosters`) rather than registering the run again; a departed member is nobody's callee from then on.
- A superseded pass refuses calls `RUN_BUSY` before minting ids. Unknown tool arguments are refused. Call tools carry `ALWAYS_LOADED_TOOL_META`.
- A call's title is the caller's `title`, else `callTitleFromMessage` (`utils/call-title.ts`; its cases are `v1/agents/__tests__/call-title-cases.json`). Every reader of a stored title goes through `callStartedTitle`, and a client draws the served `title`, never reading the brief for one. A stored title that is its message's first line is treated as derived, a caller's own included (user decision 2026-12-18).
- A call may name a `folder` inside the run's folder (`utils/call-folder.ts`, judged on its real path, before an id is minted). The conversation keeps it (`FOLDER_MISMATCH` on another), and every callee turn re-checks it into a turn-local cwd, never the pass's shared `cwd`. Account pins stay on the run's folder.
- A callee's kept process is keyed by its CONVERSATION (`<runId>::call:<first call id>`). A continuation while a call on it is live is refused `THREAD_BUSY`. Install the process closer after `startTurn`; rebind the off-turn sink every turn.
- A conversation's live plane is written under one owner key at a time (`PartialStreamService.moveConversation`): a callee turn that takes it under a new call's key closes the previous key on the pass's write chain, or a stretch opened off-turn under the old call stays open on every client.
- claude question-capable turns (callees and callers) spawn in ask mode with the daemon auto-approving plain permissions (bypass mode strips AskUserQuestion) — only for an `auto` member; an explicit `ask` member keeps the human card.
- cursor `cursor/ask_question` must never be declined `-32601` (cursor would replay it as permissions that `auto` approves). A free-text answer naming no option is sent as `skipped`.

## Slots and waits

- Active-turn cap (`Team.maxActiveTurns`, never above `MAX_PARALLEL_AGENTS`): one gate per pass (`utils/turn-semaphore.ts`) counts callee turns at every depth. Only a FRESH call waits (a `queuedCall` row, twin of the renderer's `CallBlockEntry.queued`). A turn blocked in a wait, on its parked question or on a card stops counting, and is counted again WITHOUT waiting when it unblocks; a wake never waits either. Never make a blocked or returning turn re-acquire through the queue: a turn holding a slot while waiting on turns that need one deadlocks the run.
- `await_agent` / sync `call_agent` are bounded at 80% of the CLI's tool-call deadline (`toolCallHandBackMs`, the one source of that share) and by `DEFAULT_AWAIT_TIMEOUT_MS`; never unbounded. A user message releases waits. The daemon stopping releases every wait and refuses new ones (answered `pending`, no result marked collected), because the HTTP server closes only once every request has answered.
- `awaitingCalls` counts only the message targets inside a wait or in the grace gap after one (`AWAIT_GAP_GRACE_MS`), kept apart from `waitingOwners`, which still means "inside a wait". `rootsWorking` stops counting the lead while its own turn is HELD for background sub-agents: its reply is over, and a message delivered into it ends the hold.
- A parked question's 30-min TTL is suspended while its owner is blocked, or while the owner's conversation stands on a user card it handed over, and while that card stands the owner's turn ending orphans no question it was told about; blockers are a set of named cards, not a count.

## What an open call is doing

- `CallBroker.callActivities` (`queued`, `working`, `waiting`, `stalled`) is the one answer, served on run state and on every reply the caller gets about an open call.
- Silence watchdog (`utils/call-activity.ts`; user decision 2026-12-14: `CALL_SILENCE_MS` 10 minutes, `CALL_TOOL_SILENCE_MS` 30 with a tool call open): a silent call reads `stalled` until its callee produces anything, and is never settled by it. A message delivered to the callee restarts the window but is not its output, so it ends no stall, and neither do the rows of the turn it opens: every stall's end is written as a `stalledCall: false` row (on the `restartContinued` row for a call a restart cut off), and a client takes the mark off on that row or on `call_result` and nothing else. Suspended while the call is queued, waits, or a sub-agent is out; a call held ONLY by its callee's off-turn stretch is timed as a turn is, so that sink feeds the watchdog what the in-turn one does (`noteCalleeSpeech`, `noteCalleeWork`). The caller is told once per stall; never for a fire-and-forget call. The callee turn's own deadline (`CALLEE_TURN_SILENCE_MS`) is longer, so a stall stands long enough to be acted on.
- The user's presses, open to a paired device: Stop call works on any running call (user decision 2026-12-18) and settles it `CALLEE_CANCELLED` as stopped by the user, its caller told and woken as for any call that ends (unlike `cancel_agent`). Resume is for a stalled call only (`409 CALL_NOT_STALLED`) and goes on inside the same call: the silent process is retired, its `turn_cancelled` row marked `continues: true` (or it reads as a Stop), and the session resumed, or the brief given again when there is none. For a call held by a silent stretch it closes that process and wakes the hold. Both settle through the broker's own cancel (`stopCall`), never a signal to a process the daemon did not confirm.
- Trusting a folder a callee's CLI refused makes the call AGAIN as a new async call (`call_started.retryOf`), once per failed call; only that call's turn carries `trustedFolder`. The press is open to a paired device; the caller is told, and with no live pass one starts that opens no lead turn. Until the press, the run's next pass or a completed call to that callee and folder, a new call to them is refused `WORKSPACE_TRUST_REQUIRED` before any launch, and the envelope reads `CALLEE_BLOCKED[workspace_trust_required]`, never `CALLEE_FAILED[crashed]`, whose arm is a retry.
- `CallBroker.callsWaiting` (`RunWire.callsWaiting`) says what a run waits on while no member of it works, and is null otherwise.

## A callee's turn that ends early

- With its own calls running, it is HELD inside the same call (`holdCall`; the `heldCall` row is a twin of the renderer's `transcript-groups.ts`). Wakes for a held conversation go to the hold; `MAX_CALL_WAKES` bounds it.
- With monitors running or their output undelivered, it is held too (`owesHold` and `reviewHold` read `monitorsOwed`), against `MAX_MONITOR_WAKES`; past it the monitors are stopped and the call settles on the answer it has. Cancelling the call, or settling without a hold, stops its monitors.
- With detached commands running, it is NOT held (a dev server never ends): the call settles, and its envelope lists them from the CONVERSATION's shell rows as fact, never as an instruction. Command words go through `quotedCommand`, which masks env values, credentials and URL passwords. A failed read names none and never costs the call its result.
- While its process works by itself (an off-turn stretch), it is held too (`callWaitsForStretch`), so a monitor stopped inside that work never settles the call on an interim answer. The stretch's last words become the answer (`stretchReportOf`), the turn's own riding along as `earlier_text`; one that ends with none, fails, loses its process or stands on a request nobody can answer settles on the answer there is, and one that falls silent reads `stalled`. Never on a CLI that does not report a stretch's end (`backgroundWork.stretchEndUnreportedReason`): the call would hang until its process is reaped. Stopping the call closes that process.
- An off-turn stretch on a SETTLED call that ends with a final message is a later report (`noteLateReport`): it becomes the call's result again (an answer not yet collected rides along as `earlier_text`, never replaced), told or woken for. Never for a fire-and-forget call, one its caller cancelled, or one still open. While it runs, `await_agent` waits for it, never answering `already_collected` or `NO_OPEN_CALLS`.

## Results, cancels and messages

- A caller still working when its async call settles is told inside its turn (`tellWorkingOwnerFinished`), never while it waits on its own calls, and `told` stays false so `drainCaller` still wakes it. Its row carries the call that conversation answers (`inAnsweredCall`); the call a row is ABOUT rides nested keys, never the top-level `callId` (`CallNoticeRowWire`, twins `agent-event-payload.ts` and `wake-payload.ts`), or it is drawn as a stray block.
- A collected result is answered `{status: 'already_collected', can_receive_new: true}`: a status, never an error, never its report again, and never a reason to poll.
- `message_agent`, `cancel_agent` and `answer_agent` refuse a finished call the asker owns `CALL_FINISHED`; only ownership reads as `UNKNOWN_CALL`. A message not yet takeable is queued, never refused (`CALLEE_PARKED` when parked); undelivered ones are written as `outcome: 'undelivered'` and told to the conversation that sent them at its next turn, never by a wake of their own.
- `cancel_agent` shows no card, requires a reason and cascades to calls made inside; finished work is never stamped cancelled, but a call whose turn ended with calls or monitors still out has not finished and is cancelled like a running one. The broker collects that call as it settles: the caller is neither told nor woken about it.
- A Stop and a `cancel_agent` reach a turn still being prepared, before it has a handle: any new await on the way to a spawn goes through `preparing`, and the stop is asked once more in the same tick as the spawn. Such a turn ends `cancelled`, spawns nothing, and is never handed to the next pool member.
- `CALLEE_FAILED[<class>]` messages pass through `redactSecrets`; `resetsAt` stays verbatim. Patterns are per-CLI config and must never carry the `g` flag.
- Cache facts are a tool answer (`list_agent_threads`), never part of the "May call" block, which is hashed into `sessionKey`. `CACHE_EXPIRED` refuses a cold, >50% resume unless `resume_cold`; geniro's own continuations are never refused.

## Surviving a restart

- Call state is rebuilt from the transcript (`v1/agents/utils/call-seed.ts`). Ids continue past the highest persisted; never re-mint `call-1`. Only a daemon's first pass rebuilds uncollected results from the rows; later passes carry the map itself (`pendingAsync`). A result with no later `await_collected` is collectable again and its caller woken once.
- A shutdown nobody asked for (`leftForBoot`) writes no ending for an unfinished call — no `call_result`, no member status row, no pool hand-on — so the boot finds it open. The turn's `turn_cancelled` row is still written, since it carries the usage; marked `continues: true` when the stop resumes by itself, and nothing reads a marked row as a Stop.
- After a `quit`, `self-update` or `restart`, or a crash the user chooses to continue, the call continues under its own id (`CallBroker.resumeCall`: a `restartContinued` row, no new `call_started`), on the pool member its newest hand-off names, resuming its session unless `AgentAdapter.sessionResumable` answers `unsaved` (then a fresh one with the transcript excerpt); on `prompt-missing` the session is resumed and the brief given again. The stop that cuts it off AGAIN decides (user decision): after a `quit` or a chosen crash continuation it continues every time; a `self-update` or `restart` fails it `CALLEE_FAILED[daemon_restart]`, so no loop runs with nobody acting.
- Reset wakes (`scheduleResetWake`) schedule only from an instant `resetInstantFrom` can place exactly. They are persisted on `Run.resetWakes` and re-armed at boot. A walk is taken only when it schedules exactly the promised agents; otherwise a note is written.
- Monitor output reaches a team conversation through `TeamExecutorService.wakeConversation` (installed by every pass, also for a team with nobody to call): held while that conversation's turn runs, never delivered into a live turn, scheduled by `scheduleOwnTurn` (the one copy of the bookkeeping `wakeNode` shares), and handed back through `onDropped` when its turn never starts. The team Stop stops the run's monitors.

## Agent pool (`TeamMember.pool`)

- Hand on only on a limit, a lapsed sign-in, or a failure before any tool call. Never when the working folder is gone or `TurnFolderService` refused the start (every member would meet it), never when the CLI refused to start for a cause that passes (`startRefused`; another member would lose the conversation), never on cancel, never on an unclassified failure mid-work. After a refused sign-in, wait for the check of the saved login so the notice names the real cause.
- Spent members are one daemon-wide record in memory (`PoolCooldowns`), keyed by account (`effectiveAccountKey`) plus model, never by run or member; the executor is its only writer. `limit` is filed by account and seen by every run; `unavailable` only for the run and member that met it. A geniro sign-in clears what a lapsed sign-in filed; a usage limit stays until its named reset, else `POOL_COOLDOWN_FALLBACK_MS`.
- A new call and every member turn start on the first of unspent, then `unavailable`, then `limit` (`poolAttemptOrder`). A conversation that has a session moves off a `limit`-spent member (unless every member is), or back to an earlier one PROVEN to work again, or named by this very call and unspent; never back on a guessed cooldown lapsing, nor while its process holds work (a running command or a parked card would be stopped).
- A `member` the caller names is a PREFERENCE, never a pin (user decision 2026-11-16): it is tried first unless a usage limit holds it, still hands on, and naming another changes the preference. The envelope says why another member ran the call.
- The user's own pick of a member's pool member (`setOwnPoolMember`) is a pin (`pinnedByUser` on the hand-off row): it applies on the pass's own write chain, so no turn of that conversation starts halfway through; a running turn is never cut (the pick waits for the next one), and a fall-through hand-on releases it.
- Every move writes the same `nodePoolHandOff` row, retires the kept process and opens the new member with that conversation's recent history and original brief, through `redactSecrets`; another conversation's rows never go. If the new member refuses before any tool call, the turn returns to the one it left and resumes its session; if it had already made tool calls, the member it left starts a fresh session with the transcript, since its old session never saw that work. A handed-on attempt writes no terminal row.
- `node_state` belongs to member 1; spend rows name their own member's agent and model. `calleeSummary` never names a member's config directory (it goes to the caller's provider).

## A member's MCP servers

- `mcpDisabled` writes no CLI config and joins `sessionKey`; geniro's own server is never switched off. claude: `deniedMcpServers` in `--settings` plus one variadic `--disallowedTools` that always carries `Monitor` (geniro's `monitor` replaces it); codex: overrides only for names its config defines (an unknown name fails `thread/start`); cursor: a throwaway `CURSOR_DATA_DIR` with symlinks into the user's store.
- `mcpAllowed` (null = every server) is the ONLY set of the user's servers its turns load, beside geniro's own; also no CLI config, also in `sessionKey`, and passed only to a CLI whose `allowListUnavailableReason` is null. An account connector is matched by URL, which a listing must supply; one with none gets a transcript warning. Never file an MCP harvest from an allow-listed turn.

## Prompt-cache keep-alive

`PromptCacheKeepAliveService` warms only the LEAD's own conversation, only while the broker says it is owed a call or a monitor (never a usage-limit reset, never a user's card), on a CLI whose `promptCacheWarmupUnavailableReason` is null. A warm-up is a one-shot start with every tool blocked, registered in `ProcessRegistry`, that writes no item. It is armed only by a completed turn and ends at that conversation's next turn start, on Stop, archive, delete and shutdown, and after a warm-up that failed or missed the cache; never warm a lapsed cache. claude's forks the session and saves nothing, so its prompt never enters the user's conversation; its tool block is a hook, so `disableAllHooks: false` goes in the same `--settings`, or a user who switched hooks off would let the warm-up run tools. Its caps are the constants beside it; its spend is `daemon-stats.md`.