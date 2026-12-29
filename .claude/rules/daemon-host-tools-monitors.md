---
description: Host tools — monitor, stop_monitor and list_monitors: the managed stream, batching, delivery between turns, monitor rows and the boot sweep
paths:
  - "apps/daemon/src/v1/agents/**/monitor*"
  - "apps/daemon/src/v1/agents/**/managed-stream*"
  - "apps/daemon/src/v1/agents/**/command-shell*"
  - "apps/daemon/src/v1/teams/services/monitor-graph-delivery*"
  - "apps/daemon/src/v1/mcp/tools/monitor/**"
  - "apps/daemon/src/v1/mcp/tools/stop-monitor/**"
  - "apps/daemon/src/v1/mcp/tools/list-monitors/**"
---

# Host tools — monitors

`monitor` / `stop_monitor` / `list_monitors`: `MonitorBroker` over the leaf `MonitorRegistry`, an agent's shell command whose output wakes it.

- Its command line runs under `COMMAND_SHELL` (`utils/command-shell.ts`: zsh, `/bin/sh` without it), the one `sh.run` uses, so `~/.zshenv` and the kill guard's `kill` reach it; a plugin's command keeps `/bin/sh`, as its description promises.
- Both lines go through `commandShellLine`, which has zsh read unquoted words as sh does (user decision 2026-12-24): an unmatched or malformed glob stays as written, an unquoted `$var` is split, and `no_multios` keeps `> $file` to one file where the path holds a space. The line sets the options itself, never `zsh -o`: start-up files run by zsh's own rules, or the kill guard's `path=(…)` would split a folder with a space. `$var` holding a pattern is not expanded: a value would then also run zsh's `(e:…:)` qualifiers. `COMMAND_SHELL_TEXT` is what both tools tell a model.
- Because of the split, `readCommandLine` also reads a command with the words of a variable its line set (`T="5 rm x"; timeout $T ls` meets a deny of `rm`), only where the shell splits it: never inside quotes, an assignment or a redirection. That reading is added to the plain one, so it only makes a verdict stricter.
- What `~/.zshenv` prints, then or later, is no event of the command: zsh starts with stdout and stderr on /dev/null and the two pipes on fds 7 and 8, and a wrapper, which runs after start-up, moves them to 1 and 2, closes 7 and 8 and `eval`s the command (`launchOf` in `utils/managed-stream.ts`; `/bin/sh` reads no start-up file and gets the bare line). The `eval` is needed: a redirect in the `-c` string would be lost with the command's own syntax error, which zsh finds before it runs any of it. A shell that ends in start-up reports its raw exit code.
- Spawned by `startManagedStream` (`utils/managed-stream.ts`) as a detached, journaled group under the ProcessRegistry key `monitor:<runId>:<id>`, never the bare run id, which would read as a busy run. The group is ended the moment the shell exits; KILL only while a member seen at the exit still lives in it with its start time.
- Output is batched and masked by `MonitorBatcher` before lines are cut. Out-of-range arguments are refused, never clamped (a long `description` is the one exception). Refused too: a `tail -f` piped into a reader that stops early (it hangs until the timeout), and a command the same conversation already runs. Stopping one already ended is a normal result; another conversation's is refused.
- A conversation (`owner.caller`) runs at most `MONITOR_CONVERSATION_MAX` (8), a whole run `MONITOR_RUN_MAX` (24). One being stopped frees its conversation's slot at once but holds the run's until it exits. A restart starts none again, so what an agent starts after one is counted like any other. The refusal names the caller's own monitors it can stop and counts the others.
- Offered only where a geniro tool call is put to the user first or the turn is `auto` (`offersMonitorTools`; every pool member must pass). Never auto-approved: no `isHost<Name>Call`. The CLI's remember choices remember the TOOL, so the permission card says remembering approves every later monitor command (user decision).

## Delivery

- Never into a running turn, on any CLI: output is held and goes out when the turn ends, a chat's through `MonitorChatDelivery`, a team conversation's through `TeamExecutorService.wakeConversation`. The opening row is the monitor's `system` row, not a user message.
- A chat's delivery waits for listen, for a running turn and for a standing card. A failed send is retried at the next settled turn or after a delay, never on new output; the last allowed failure stops the run's monitors, owes the next turn a note with the output it never got, and writes a warning. A failure after the opening row counts as the last one, with the output left out of the note: a retry would show it twice. The settle a failed send announces is not a settled turn to retry at, and a host turn that could not start gives the run back the status it had. The thread's Stop drops it, and an archived chat stops its monitors.
- The text sits in a `monitor-output-<random>` fence after a line saying it is the command's output, and names the monitors still running, or output that looks final reads as the monitor being over.
- A turn only the output of still-running monitors woke settles with `hostTurn`, which the renderer reports as a `monitor` event, off by default; a monitor's end, a host wake or no monitor left makes it news.

## Rows and restarts

- `monitors[]` on a `system` payload is a twin of the renderer's `chats/monitor-payload.ts`. Every start gets exactly one end: `MonitorRowWriter` writes an unannounced one, and a delivery that drops a message writes the end it carried.
- `MonitorOutcomeSweep` (boot) ends every monitor with no end as `interrupted` and tells its owner: through the run's continuation record where the run continues, else a wake or, after a crash, a note on the next turn. An archived or cancelled run gets only the end row: no wake, no note. Ids never repeat across launches. A monitor is never started again.

## The user's Stop (user decision 2026-12-16)

- Stopping a monitor of a member's OWN conversation starts no turn: `stopForUser` announces the end at the press, and `MonitorStopNotes` writes the debt first and the end row second, both before the route answers. At boot the owed stops are read back before the reconcile, so one with no end row yet closes as `stopped`, never as `interrupted`, and wakes nobody. The next turn of that conversation carries the note and the unread output once. A callee's monitor wakes it as before, since its call stays open on it.
- **Tell the agent now** opens a turn at the press through `HostWakeBus` with every stop owed to that conversation; it is withdrawn once another turn carried the notes first. On this press alone a finished team run no pass drives is started again (`continueAsHost`); any other host wake it refuses waits as a note for its next turn.
- An untold stop is a fact of the run (`monitorsStopped`), announced in one event with `monitorsOpen`. It holds the stage nudge and keeps a flagged thread out of the done column.
