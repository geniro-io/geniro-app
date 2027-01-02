---
description: Run processes — the run tag, attribution, naming, kills and sweeps, left commands, idle reap, resource alerts, the kill guard
paths:
  - "apps/daemon/src/v1/agents/**/run-process*"
  - "apps/daemon/src/v1/agents/**/run-idle-reap*"
  - "apps/daemon/src/v1/agents/**/run-teardown*"
  - "apps/daemon/src/v1/agents/**/resource-*"
  - "apps/daemon/src/v1/agents/**/process-*"
  - "apps/daemon/src/v1/agents/**/stranded-*"
  - "apps/daemon/src/v1/agents/**/kill-tree*"
  - "apps/daemon/src/v1/agents/**/child-*"
  - "apps/daemon/src/v1/agents/**/run-ps*"
  - "apps/daemon/src/v1/agents/**/managed-*"
  - "apps/daemon/src/v1/agents/**/action-command*"
  - "apps/daemon/src/v1/agents/**/action-stop*"
  - "apps/daemon/src/v1/agents/**/chat-shells*"
  - "apps/daemon/src/v1/agents/**/monitor.registry*"
  - "apps/daemon/src/v1/agents/**/agent-session*"
  - "apps/daemon/src/utils/process-identity*"
  - "apps/daemon/src/v1/agents/utils/command-text*"
---
# Run processes

## Attribution

- Spawn every run-scoped CLI and command action with `runTagEnv`, merged last so nothing replaces it. `RunProcessAttribution` is the ONE answer to "which processes are this run's": the readout, the reaper and the sweep all ask it, so what a thread shows as detached is what archiving it ends.
- What is never attributed is decided by STRUCTURE, never by a program's name (the container VM's `/_lima/` is the one named exception). Do not add name lists: a name decides nothing reliably, and macOS offers apps no process containment.
- Known limit: what the agent detached itself (`cmd &`, `nohup`) is never recorded.
- `ps` reads go through `runPs` (`LC_ALL=C`): `lstart` follows the locale, and an unparsed table reads as unreadable. macOS hides the env of its own platform binaries and turbo strips the tag from its tasks, which is why descendants are included.

## Kills

- `RunProcessReaper` signals explicit pids only, each re-confirmed by start time before TERM and KILL; nothing over `RUN_PROCESS_CAP` or when `ps` fails.
- An agent's stop action (`stopCandidates` / `stopRecorded`) is the one path that may stop a process under a LIVE CLI: never the CLI or its own process group (its MCP servers).
- A detached command's Stop (`ChatShellsService.kill`) signals only what a fresh reading confirms as the run's, and never what the session recorded for another command. Any doubt ends nothing, says so and keeps the row.
- **Names.** What a run runs is named by its programs (`processName`: the file the kernel started, on Linux from `/proc`, since a process may rewrite everything `ps` prints), its folder, ports and pid, never by an argument or its environment: any of them can be a secret, a paired phone reads the answer too, and no list of patterns is complete.
- Archive and delete end everything a run started through `RunTeardownService.endProcesses`.

## Left commands

- A CLI that dies without its own shutdown leaves its detached commands running, and a system binary among them loses the tag. So while a command runs its session records the process groups it runs in, never the CLI's own group.
- One reading per burst searches the table once for all commands and shares the answer (`readCommands`): comparing each command with all the others held the daemon for tens of seconds.
- Whether a command is still alive (`isCommandRunning`) is a looser question, asked by the beginning of its text: `ps` may lack its end, and a strict answer takes a living command off the list. Never choose what to stop by it.

## Idle runs

- After an idle stop the run's next prompt names only executables, since an argv read from the process table can carry a credential; its row shows the commands masked (`maskedCommand`). Accepted: a dev server used only in the browser is stopped after the idle window too.
- Monitors are daemon-owned and found by `MonitorRegistry`, never by attribution.

## Resource alerts

- A resource alert never stops anything itself: its Stop is the user's press, through `stopRecorded`, only for a process that was a candidate when the alert was raised.

## Kill guard

- The guard in every child's shell (`utils/child-kill-guard.ts`) refuses PID 1, 0 or -1, more than `KILL_GUARD_TARGET_LIMIT` targets in one call, and a process of macOS's own, told by structure and never by name. `pkill` and `killall` are refused outright: an agent lists with `pgrep` and kills the PIDs it checked.
- The guard is a backstop, not containment: `builtin kill`, an absolute `/bin/kill`, `/bin/sh`, an interactive bash, `zsh -f`, `sudo kill` and other languages' kill calls pass it.
- The guard's specs use a recorder in place of both kills and a stub `ps`; never let a test reach a real kill.
