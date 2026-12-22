---
description: Run processes — the run tag, attribution, usage readout, reaper and sweeps, idle reap, left commands, resource alerts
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
  - "apps/daemon/src/v1/agents/**/chat-shells*"
  - "apps/daemon/src/utils/process-identity*"
  - "apps/daemon/src/v1/agents/**/monitor.registry*"
  - "apps/daemon/src/v1/agents/**/agent-session*"
---
# Run processes

`utils/run-process-scan.ts`, `services/run-process-attribution.service.ts`.

## Attribution

- Every run-scoped CLI and command action is spawned with `runTagEnv` (`GENIRO_RUN_ID`, `GENIRO_RUN_OWNER`), merged last so nothing replaces it. `RunProcessAttribution` is the ONE answer to "which processes are this run's": tagged processes of this owner plus their descendants, each in exactly one run. The readout, the reaper and the sweep all ask it, so what a thread shows as detached is what archiving it ends. Readouts may share a recent reading; kills always take a fresh one.
- What is never attributed is decided by STRUCTURE, never by a program's name: the daemon and its ancestors, a run the daemon itself carries the tag of, pid ≤ 1, another uid, a process on an open terminal, and `isOutsideAnyRun` (executables under `/System`, `/usr/libexec`, `/Applications`, `~/Applications`, and the container VM's `/_lima/`, the one named exception). Never the HOST of a terminal: codex runs commands on a pseudo-terminal. Do not add name lists: a name decides nothing reliably, and macOS offers apps no process containment.
- Known limits: a shared helper or tmux an agent first started is its thread's; a system binary whose parent is gone shows no tag, so only the left-command stop reaches it; what the agent detached itself (`cmd &`, `nohup`) is never recorded.
- `ps` reads go through `runPs` (`LC_ALL=C`): `lstart` follows the locale, and an unparsed table reads as unreadable. macOS hides the env of its own platform binaries and turbo strips the tag from its tasks, which is why descendants are included.

## Kills

- `RunProcessReaper`: explicit pids only, each re-confirmed by start time before TERM and KILL; nothing over `RUN_PROCESS_CAP` or when `ps` fails. Logs name the executable, never the argv.
- Archive and the sweeps never reap a run the registry holds a live agent under, asked after the scan. A reap queued for a gone run re-asks the database that it is still gone.
- A process-panel stop may take selected detached pids while an agent is live, but excludes every registry-held CLI tree; any selected pid outside the run's detached set refuses the whole request.
- An agent's stop action (`stopCandidates` / `stopRecorded`) is the one path that may stop a process under a LIVE CLI: never the CLI or its own process group (its MCP servers), only targets still the same process and still a candidate at the press; one alive but no longer a candidate refuses the whole press (`PROCESS_CHANGED`).
- A detached command's Stop (`ChatShellsService.kill`) signals only what a fresh reading confirms as the run's: the groups its live session recorded while a recorded member anchors them, else the candidates its text matches. Never a text match elsewhere in the table: then it stops nothing, keeps the row and says why. A Stop of one command never takes a process another open command also matches.
- Archive and delete end everything through `RunTeardownService.endProcesses` (scripts, command actions, monitors, `closeRun`, then the reaper). A finished card reaps through `RunIdleReapService.reap` after its own graceful close. `RunProcessSweep` reaps what runs gone or archived in THIS database still run.

## Left commands

- A CLI that dies without its own shutdown leaves its detached commands running, and a system binary among them loses the tag. So from the moment a command is reported running until it ends, its session records the process groups the command runs in and their members' start times (`recordCommandGroups`), never the CLI's own group. A command is found by its text (`commandTargets`); one that holds groups is searched for only among them, and never takes a process another running command holds.
- When the process ends, whatever ended it but shutdown, `stopLeftGroups` acts after the kill grace, on a group only while a recorded member is still alive in it with its recorded start time (a pgid cannot be reused while a member lives), minus the daemon's chain, the fenced pids and every registry-held tree.
- Every change is mirrored into the child journal (`children.json`), so after a daemon death `StrandedChildReaper` hands each entry to the same stop at the next boot, with the same anchoring, fences and cap.
- One reading per burst searches the table once for all commands and shares the answer (`targetsIn`): comparing each command with all the others held the daemon for tens of seconds.

## Idle runs

- Once a run has sat unused for the kept-session window, what its agents left running outside any CLI is stopped too (`RunIdleReapService`), from the registry's idle close or from the sweep after a restart or an eviction. "Used" is the newest transcript row or the last wake, and the sweep waits until Electron has pushed the user's window. The reap skips only a run that is held: a command action or a monitor running.
- When it stopped anything it writes one run-level `warning` row and owes the run's next turn a prompt line naming only executables, since an argv read from the process table can carry a credential. A command the CLI tracks (`shellsRunning`) keeps the run from going idle.
- Monitors are daemon-owned and found by `MonitorRegistry`, never by attribution; Stop stops one through the registry, with its whole process group.

## Resource alerts

- `ResourceWatchService` (`utils/resource-alert-rules.ts`) reads only while some thread has processes. A condition fires once and clears only `RE_ARM_RATIO` below its line; an unreadable value never starts one. Low disk names no thread and never offers Stop, since no process figure shows what fills a disk.
- It never stops anything itself: the alert's Stop is the user's press, through `stopRecorded`, only for a process that was a candidate when the alert was raised. A growth alert that clears, is stopped or is dismissed starts a quiet period for its thread.

## Kill guard

- `utils/child-kill-guard.ts` writes `<userData>/kill-guard/` before any child, and `buildChildEnv` points every child at it last: `ZDOTDIR` proxies that source the user's own files, `BASH_ENV`, and `bin/kill`, `bin/pkill`, `bin/killall` shims first on `PATH`.
- It refuses PID 1, 0 or -1, more than `KILL_GUARD_TARGET_LIMIT` targets in one call, and a process of macOS's own — launchd's job by structure (parent PID 1, leading its group) running from a system folder, never by name. `pkill` and `killall` are refused outright: an agent lists with `pgrep` and kills the PIDs it checked. A table that cannot be read lets the call through (a sandbox refuses `ps`).
- It is a backstop, not containment: `builtin kill`, an absolute `/bin/kill`, `/bin/sh`, an interactive bash, `zsh -f`, `sudo kill` and other languages' kill calls pass it. The user's own ZDOTDIR and BASH_ENV ride `__GENIRO_USER_*`; a guard never chains to another guard.
- Its specs use a recorder in place of both kills and a stub `ps`; never let a test reach a real kill.

## Commit marking

- `utils/commit-identity.ts` and `CommitAttributionService` ride the same folder: a team member's process gets `__GENIRO_COMMIT_TRAILERS`, or in the author mode `GIT_AUTHOR_*` (never `GIT_COMMITTER_*`), from the run's snapshot (`Run.commitIdentity`). `bin/git` hands every call through unchanged but `git commit` with that env set, which gets one `--trailer` per line, so the repository's hooks still run, an amend adds nothing twice and no config is written. It then says on stderr that the lines are Geniro's, or members take them for a stray hook and amend.
- `buildChildEnv` strips an inherited `__GENIRO_COMMIT_TRAILERS`. An absolute `/usr/bin/git` and a git alias are not covered. Its spec runs real git in temp repositories, never the user's config.
