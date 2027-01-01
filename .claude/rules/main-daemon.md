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
  - "apps/daemon/src/utils/handshake*"
  - "apps/daemon/src/utils/instance-lock*"
---
# Daemon supervision

- Replace a stale daemon only when it is not busy and its identity is re-confirmed; the check fails toward busy, because replacing one kills its agent children.
- The root `dev` script stays `turbo run dev --filter=@geniro/ui`, with the otherwise unused `@geniro/daemon` dependency: that is what rebuilds `dist/` before launch.
- Every spawned daemon gets `GENIRO_IDLE_EXIT_MS` and `GENIRO_SYSTEM_LOCALE`.
- The pidfile's `pidStartedAtMs` is the kernel's start time (`ps lstart`, under the C locale on both sides), never `process.uptime()`: the pid ran `taskpolicy` before node.
- Before signalling a daemon, write the cause to `daemon-stop-cause`, only for one seen serving: overwriting an unread `crash` would let the autopilot restart crash-cut cards unattended. No word of the daemon's stderr is written anywhere, since it can quote the user's files.
- Closing the window on darwin hides it, because notification decisions live in the renderer.
- Nothing is torn down before the window has answered what to do with its unsaved edits, a cancelled quit leaves the app whole, and `app.relaunch()` is called only once the quit goes through. A page's `beforeunload` alone would cancel a quit or a reload in silence.

## Staying awake

- **Keep awake** (`keep-awake.ts`) polls `GET /v1/agents/activity`, never a socket, which would hold the daemon off its idle exit. Keep awake never holds the display.
