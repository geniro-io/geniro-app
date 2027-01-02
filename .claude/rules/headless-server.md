---
description: Geniro without a window on a Linux server — what it shares with the app, pairing over SSH, updates, the data lock, who its owner is
paths:
  - "apps/ui/src/server/**"
  - "apps/ui/vite.server.config.mts"
  - "apps/ui/src/main/background-work*"
  - "apps/ui/src/main/settings-pushes*"
  - "apps/ui/src/main/ipc-registry*"
  - "scripts/server/**"
  - "scripts/install.sh"
  - "scripts/server-install.mjs"
  - "scripts/build-server.mjs"
  - "apps/ui/scripts/host-text*"
---
# Geniro without a window

`apps/ui/src/server/`, a second build (`vite.server.config.mts` → `out/server/index.js`, run by plain Node; `scripts/build-server.mjs` packs it for Linux). It supervises the daemon and serves the gateway with the same code as the app.

- `server/electron.ts` stands in for `electron`: only what the shared code reads. A main-process module the server reaches must not need more of Electron than it has; what needs a screen answers a refusal that says so.
- What the daemon is told of the settings comes from one module for both (`settings-pushes.ts`), and the work with no window open from another (`apps/ui/src/main/AGENTS.md` → _Git_).
- No board may ever be open on a server, so there `BackgroundWork` also collects the worktree of a card just finished, and all of them by the hour. On a Mac the open board and a launch do.
- `connect/`: `geniro connect`, `accept` and `devices`. The service alone writes `authorized_keys`, through `control.ts`. One line at a time, kept in memory: a restart closes it. The service signs a removed Mac out as well as taking its key.
- `updates.ts` asks the root service of `scripts/server/` for a newer version and never touches the program itself; the two agree on a file each (`/var/lib/geniro`). The installer it runs asks this service to make way (`geniro give-way`) right before the restart: the answer that no agent works and the end of the daemon are one step, so no turn starts between them.
- `data-lock.ts` holds `<data>/server.lock` for the life of the process, taken before anything there is read or written: a second Geniro names the folder and leaves. The lock is SQLite's, so a killed process leaves none behind.
- `server/imports.spec.ts` walks what the server imports and fails on a name `server/electron.ts` lacks.
- Every channel keeps its `RemotePolicy`. `denyGuests` marks one refused to a paired device and answered to the owner of a server; `denyRemotely` stays refused to both. An owner never makes a request valid that its schema refuses.
- It never exits for want of clients, and stops the daemon with the cause `restart`, so a turn it cut off goes on after the start.
- In the renderer: `isRemoteRuntime()` says the page is not in Electron, `isGuestDevice()` that it lacks the owner's rights, `serverName()` that Geniro has no Mac under it. Ask the one the branch is about.
- Words that name "your Mac" stay as written in the source: the build wraps them (`scripts/host-text.ts`), and a server's page puts the machine's name there. Specs and Storybook have no such wrap.
