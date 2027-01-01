---
description: Daemon supervision — adopting, replacing and stopping the daemon, keeping it and the Mac awake, quitting
paths:
  - "apps/ui/src/main/daemon-*"
  - "apps/ui/src/main/keep-awake*"
  - "apps/ui/src/main/quit-teardown*"
  - "apps/ui/src/main/unsaved-edits*"
  - "apps/ui/src/main/headless*"
  - "apps/ui/src/main/index.ts"
  - "apps/daemon/src/main.ts"
  - "apps/daemon/src/utils/stop-cause*"
---
# Daemon supervision

`daemon-supervisor.ts`. `ensureDaemon()` is the one path that launch, `activate` and Retry take; `start()` joins an in-flight restart.

- A healthy daemon of a prior instance is adopted only after checking pid, `/health/check`, identity, `version` and the `entry` stamp (`mayAdopt`), the only "is this the current build" signal: the same path with a changed mtime or size is a rebuild, a different path (`pnpm daemon:dev`) is left alone.
- Replace a stale daemon only when it is not busy and its identity is re-confirmed; the check fails toward busy, because replacing one kills its agent children. A live pid that fails health or identity is refused, never signalled, and no second daemon starts. One exception: when its start time was read and proves the pid is another process now, only the pidfile is swept and a new daemon starts. An owned child that is already stopping is waited for first.
- The root `dev` script stays `turbo run dev --filter=@geniro/ui`, with the otherwise unused `@geniro/daemon` dependency: that is what rebuilds `dist/` before launch.
- Every spawned daemon gets `GENIRO_IDLE_EXIT_MS` and `GENIRO_SYSTEM_LOCALE`.
- On macOS the daemon starts through `/usr/sbin/taskpolicy -a`, which becomes the daemon (same pid): its main thread runs at an application's priority, what it starts stays ordinary. Only when `taskpolicy` surely never ran the daemon (it could not be spawned, or exited 64/66 with its own message and nothing from the daemon) is it started plainly, once; every later start of that app process is plain too.
- The pidfile's `pidStartedAtMs` is the kernel's start time (`ps lstart`, under the C locale on both sides), never `process.uptime()`: the pid ran `taskpolicy` before node. An older daemon wrote node's own, so the start `daemon.lock` records for that pid confirms identity too.
- An unexpected exit is respawned with a capped backoff; stop, restart, quit and idle are not. A migration failure (exit 78) changes the start: `daemon-migrations.md`. A start that compacts the database first waits `COMPACTING_START_TIMEOUT_MS`.
- Before signalling a daemon, write the cause to `daemon-stop-cause`, only for one seen serving: overwriting an unread `crash` would let the autopilot restart crash-cut cards unattended. Every exit the app did not end itself, and every daemon it had to SIGKILL after the grace, is recorded in `daemon-exit.json` for the next boot. A daemon that aborts after V8's out-of-memory line marks that record `outOfMemory`; no word of its stderr is written anywhere, since it can quote the user's files, and the next daemon is not spawned until an aborted one's stderr is read (at most `LAST_WORDS_WAIT_MS`).
- Closing the window on darwin hides it, because notification decisions live in the renderer. `before-quit` runs each step isolated (`quit-teardown.ts`).
- A quit and a reload first have the window write its edits (`unsaved-edits.ts`) and ask only over what could not be written. Nothing is torn down before the answer, a cancelled quit leaves the app whole, and `app.relaunch()` is called only once the quit goes through. A page's `beforeunload` alone would cancel either in silence.

## Staying awake

- **Daemon keepalive** holds one authenticated socket while a project is armed, a schedule is enabled, Slack is set up, a plugin's schedule has a run ahead or an approved start waits, so the idle exit does not fire with every window closed. An unauthenticated client is not counted.
- **Keep awake** (`keep-awake.ts`) polls `GET /v1/agents/activity`, never a socket, which would hold the daemon off its idle exit. A failed reading never starts a hold; it never holds the display.
