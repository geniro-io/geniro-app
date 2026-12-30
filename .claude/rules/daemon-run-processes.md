---
description: Run processes — the run tag, attribution, usage readout, reaper and sweeps, idle reap, left commands, resource alerts, a project's GitHub account
paths:
  - "apps/daemon/src/v1/agents/**/run-process*"
  - "apps/daemon/src/v1/agents/**/run-idle-reap*"
  - "apps/daemon/src/v1/agents/**/run-teardown*"
  - "apps/daemon/src/v1/agents/**/resource-*"
  - "apps/daemon/src/v1/agents/**/process-*"
  - "apps/daemon/src/v1/agents/**/stranded-*"
  - "apps/daemon/src/v1/agents/**/kill-tree*"
  - "apps/daemon/src/v1/agents/**/child-*"
  - "apps/daemon/src/v1/agents/**/code-account*"
  - "apps/daemon/src/v1/code-accounts/services/github-account*"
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

- Every run-scoped CLI and command action is spawned with `runTagEnv` (`GENIRO_RUN_ID`, `GENIRO_RUN_OWNER`), merged last so nothing replaces it. `RunProcessAttribution` is the ONE answer to "which processes are this run's": tagged processes of this owner plus their descendants, each in exactly one run. The tag counts only in the environment, the text `ps -E` prints after the process's own arguments: a command line that merely names it is not the run's, nor is a process whose environment names two runs. The readout, the reaper and the sweep all ask it, so what a thread shows as detached is what archiving it ends. Readouts may share a recent reading; kills always take a fresh one.
- What is never attributed is decided by STRUCTURE, never by a program's name: the daemon and its ancestors, a run the daemon itself carries the tag of, pid ≤ 1, another uid, a process on an open terminal, and `isOutsideAnyRun` (executables under `/System`, `/usr/libexec`, `/Applications`, `~/Applications`, and the container VM's `/_lima/`, the one named exception). Everything below such a process is left out with it. Never the HOST of a terminal: codex runs commands on a pseudo-terminal. Do not add name lists: a name decides nothing reliably, and macOS offers apps no process containment.
- Known limits: a shared helper or tmux an agent first started is its thread's; a system binary whose parent is gone shows no tag, so only the left-command stop reaches it; what the agent detached itself (`cmd &`, `nohup`) is never recorded.
- `ps` reads go through `runPs` (`LC_ALL=C`): `lstart` follows the locale, and an unparsed table reads as unreadable. macOS hides the env of its own platform binaries and turbo strips the tag from its tasks, which is why descendants are included.

## Kills

- `RunProcessReaper`: explicit pids only, each re-confirmed by start time before TERM and KILL; nothing over `RUN_PROCESS_CAP` or when `ps` fails. Logs name the executable, never the argv.
- Archive and the sweeps never reap a run the registry holds a live agent under, asked after the scan. A reap queued for a gone run re-asks the database that it is still gone.
- A process-panel stop may take selected detached pids while an agent is live, but excludes every registry-held CLI tree and every member of its process group, orphaned ones included; any selected pid outside the run's detached set refuses the whole request.
- An agent's stop action (`stopCandidates` / `stopRecorded`) is the one path that may stop a process under a LIVE CLI: never the CLI or its own process group (its MCP servers), only targets still the same process and still a candidate at the press; one alive but no longer a candidate refuses the whole press (`PROCESS_CHANGED`).
- A detached command's Stop (`ChatShellsService.kill`) signals only what a fresh reading confirms as the run's: the groups its live session recorded while a recorded member anchors them, else the candidates its text matches. Never a text match elsewhere in the table: then it stops nothing, keeps the row and says why. Only when nothing in a readable table reads as the command, and its CLI no longer reports it running, is the row closed as already stopped, or an ended command would show as running for good. A match by one command of a script never takes a process another open command matches, and a Stop never matches a heredoc's bare program name (`node -`).
- The archive dialog names what the archive ends from that same attribution (`RunProcessesService.read`, `fresh`), and `onArchive` says when it may not: over the cap, or unread. Never list there what the reaper would leave, and never show an unread table as nothing running. It names every one by `processIdentity` (_Names_), a command the run holds open included. It holds Archive until the names are read or that reading failed (`CHECK_LIMIT_MS` at most).
- **Names.** What a run runs is named by its programs (`processName`: the file the kernel started, from `lsof`, since a process may rewrite everything `ps` prints), the folder and ports the system gives (`utils/process-places.ts`) and a pid, never by an argument or its environment: any of them can be a secret, a paired phone reads the answer too, and no list of patterns is complete. `args` only picks among what is known without it: a word of the executable's own path, a package runner (`RETITLED`), or the script an interpreter runs, which must be the first word after it and a file on disk. Never add a list of options to look past: in every other case the interpreter's own name stands. So `GET /v1/chats/:runId/processes` sends no command line, a monitor's included. `commands` ties each running command to what its Stop would signal, from the same search (`ChatShellsService.stopTargets`, shared with `kill`): the question before a Stop names all of it, and `ownPids` are those no other running command matches, by which the command itself is named. That question reads the processes anew (`fresh`) as it opens and again as it is answered: what it did not name and no process it named started is shown and asked about once more, and nothing is stopped (`endsMoreThan`; the row and Output share one `CommandStopButton`). With no process found it says other commands may end too. The renderer has one wording for all of it, `processIdentity`, and reads every answer through `safeReading`: an older daemon stays attached while its agents work, and its answer has no `commands` and may hold an argument in a name.
- Archive and delete end everything through `RunTeardownService.endProcesses` (scripts, command actions, monitors, `closeRun`, then the reaper). A finished card reaps through `RunIdleReapService.reap` after its own graceful close. `RunProcessSweep` reaps what runs gone or archived in THIS database still run.

## Left commands

- A CLI that dies without its own shutdown leaves its detached commands running, and a system binary among them loses the tag. So from the moment a command is reported running until it ends, its session records the process groups the command runs in and their members' start times (`recordCommandGroups`), never the CLI's own group. A command is found by its text (`commandTargets`) among this CLI's own descendants only, never across the table; one that holds groups is searched for only among them, and never takes a process another running command holds.
- When the process ends, whatever ended it but shutdown, `stopLeftGroups` acts after the kill grace, on a group only while a recorded member is still alive in it with its recorded start time (a pgid cannot be reused while a member lives), and never on the daemon's own process group, even a recorded one. It then signals the group's members as explicit pids, minus the daemon's chain, every registry-held tree and the fenced pids, without the terminal fence: codex runs its commands on a pseudo-terminal.
- Every change is mirrored into the child journal (`children.json`), so after a daemon death `StrandedChildReaper` hands each entry to the same stop at the next boot, with the same anchoring, fences and cap. A dead CLI's groups stay in the journal until that stop has really run, and a journal whose writing daemon is still alive (pid and start time) is left alone whole.
- One reading per burst searches the table once for all commands and shares the answer (`targetsIn`): comparing each command with all the others held the daemon for tens of seconds.

## Idle runs

- Once a run has sat unused for the kept-session window, what its agents left running outside any CLI is stopped too (`RunIdleReapService`), from the registry's idle close or from the sweep after a restart or an eviction. "Used" is the newest transcript row or the last wake, and the sweep waits until Electron has pushed the user's window. `RunProcessReaper.reapIdle` skips only a run that is held, asked again after the scan: any live CLI process of it (one still closing included), a command action the user is running or a monitor. In a team, one conversation's idle close reaps nothing while another conversation of the run was used within the window. The sweep also skips a run whose CLI exited within the kill grace (`awaitingGrace`): its own MCP servers may still be stopping.
- When it stopped anything it writes one run-level `warning` row and owes the run's next turn a prompt line naming only executables, since an argv read from the process table can carry a credential; the row shows the commands masked (`maskedCommand`). A finished card's run gets the prompt line and no row, an archived or deleted run neither. Accepted: a dev server used only in the browser is stopped after the window too. A command the CLI tracks (`shellsRunning`) keeps the run from going idle.
- Monitors are daemon-owned and found by `MonitorRegistry`, never by attribution; Stop stops one through the registry, with its whole process group.

## Resource alerts

- `ResourceWatchService` (`utils/resource-alert-rules.ts`) reads the threads only while some thread has processes; with none it reads just the memory pressure or free disk a standing system alert is about, so that alert clears by itself. A condition fires once and clears only `RE_ARM_RATIO` below its line; an unreadable value never starts one. Low disk names no thread and never offers Stop, since no process figure shows what fills a disk.
- It never stops anything itself: the alert's Stop is the user's press, through `stopRecorded`, only for a process that was a candidate when the alert was raised. A growth alert that clears, is stopped or is dismissed starts a quiet period for its thread.

## Kill guard

- `utils/child-kill-guard.ts` writes `<userData>/kill-guard/` before any child, and `buildChildEnv` points every child at it last: `ZDOTDIR` proxies that source the user's own files, `BASH_ENV`, and `bin/kill`, `bin/pkill`, `bin/killall` shims first on `PATH`.
- It refuses PID 1, 0 or -1, more than `KILL_GUARD_TARGET_LIMIT` targets in one call, and a process of macOS's own — launchd's job by structure (parent PID 1, leading its group) running from a system folder, never by name. `pkill` and `killall` are refused outright: an agent lists with `pgrep` and kills the PIDs it checked. A table that cannot be read lets the call through (a sandbox refuses `ps`).
- It is a backstop, not containment: `builtin kill`, an absolute `/bin/kill`, `/bin/sh`, an interactive bash, `zsh -f`, `sudo kill` and other languages' kill calls pass it. The user's own ZDOTDIR and BASH_ENV ride `__GENIRO_USER_*`; a guard never chains to another guard.
- Its specs use a recorder in place of both kills and a stub `ps`; never let a test reach a real kill.

## GitHub account

- A project's GitHub account (`Project.githubAccount`, else the default in `code-accounts/accounts.json`) reaches a process only as env (`codeAccountEnv`): `GH_CONFIG_DIR` at a folder that names the account, empty `GH_TOKEN` and `GITHUB_TOKEN`, and one more `GIT_CONFIG_*` entry including a gitconfig whose credential helper is that `gh`. No token is in the folder: `gh` finds it in the Keychain by the name. Its `bin/gh`, first on the process's `PATH` and git's credential helper, asks for that account's own token before every call (`--no-refresh`: the call itself renews it; the output thrown away) and then runs the `gh` Geniro checked. The user's `~/.config/gh`, global git config and active account are never written.
- With no account chosen, not one variable changes, however many accounts there are.
- **It fails closed.** `gh` answers for a user without a token with the ACTIVE account's, so an account that is signed out, one whose login `gh` keeps in a file (its token is asked for under settings that name no account, so that only the Keychain answers), or a `gh` too old or missing, gets a folder with a token GitHub refuses, and a warning row says why, once for each reason. A choice that cannot be read, or a folder that cannot be written, refuses the start; Settings then still lists the accounts and asks for the default again. Never fall back to the active account. In git the helper is followed by one that answers `quit=true`, since a helper that only fails sends git on to an askpass or a prompt, and two settings keep a `~/.netrc` login from being sent: `http.proactiveAuth` asks the helper first (git 2.46 and later), and `http.emptyAuth` holds where git is older or a repository's own `http.<url>.proactiveAuth` turned that off. Never drop either: each covers the other. An account whose login is in a file, or about which `gh` gave no definite answer, is not accepted as a new choice; one already saved stays.
- The folder is written anew before every turn and every process (`CodeAccountService`); a changed choice reaches a run with its next message, and closes nothing now. What a turn starts itself (`sh.run`, monitors, hooks, goal checks) takes the account the turn was started as (`startTurn`, `envOfTurn` by caller); only the user's own press takes the project's choice of the moment.
- Every place that starts a process for a project asks `CodeAccountService`: agents, team members, `sh.run`, command buttons, monitors, goal checks, plugins and the handoff's terminal command. A new one does too. The user's own terminal tabs do not.
- The kill guard's shell files set all of this again from the folder after the user's own startup files (`codeAccountShellLines`), which may export a `GH_TOKEN`, put another `gh` first or number git's entries anew; the user's own git entries stay, before ours. Without those files a process of a chosen account is not started (`withChildKillGuard` throws).
- A copy made for a card or a project that is gone has no known account (`LOGIN_UNKNOWN`), never the one of the folder it stands in.
- Not covered: a command that names another `gh` by its path or sets `GH_TOKEN` itself, the handoff's command in the user's own shell, an SSH host alias, a token inside a remote's address, a user's own `insteadOf` rule longer than the first letter of an owner, and `~/.netrc` where a repository's config turns both `http` settings off for its exact address (`emptyAuth` alone with git before 2.46).

## Commit marking

- `utils/commit-identity.ts` and `CommitAttributionService` ride the same folder: a team member's process gets `__GENIRO_COMMIT_TRAILERS`, or in the author mode `GIT_AUTHOR_*` (never `GIT_COMMITTER_*`), from the run's snapshot (`Run.commitIdentity`). The mode is settled when the run is created: the project's own choice, else the team's, else the app's, which counts as off until Electron has pushed it. Off is a choice and is stored; only Inherit removes the key. `Geniro-Agent` is added only when the user turned it on. `bin/git` hands every call through unchanged but `git commit` with that env set, which gets one `--trailer` per line, so the repository's hooks still run, an amend adds nothing twice and no config is written. It then says on stderr that the lines are Geniro's, or members take them for a stray hook and amend.
- `buildChildEnv` strips an inherited `__GENIRO_COMMIT_TRAILERS`. An absolute `/usr/bin/git` and a git alias are not covered. Its spec runs real git in temp repositories, never the user's config.