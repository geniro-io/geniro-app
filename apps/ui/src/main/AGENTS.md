# apps/ui — main process

The Electron main process (`apps/ui/src/main/`): IPC, git and worktrees, daemon supervision, the terminal panel, the LAN gateway, app updates and the network lockdown. What reaches the network and its limits: `.claude/rules/network-constraints.md`.

## IPC and windows

- The renderer is the untrusted side: every IPC argument is validated against its zod schema (`ipc-schemas.ts`) before main acts on it.
- Every channel declares a `RemotePolicy` in `ipc-registry.ts`: `ALLOW_REMOTELY`, `allowRemotelyRedacted`, `allowRemotelyExceptFields` or `denyRemotely`. Use allow only for a handler that never reads its event: the remote bridge hands it a Proxy that throws on any read. A channel that takes a folder and is not denied asks whose folder it is, in `refuseRemoteArgs` or in its handler (`network-constraints.md` → _LAN gateway_).
- `shared/contracts.ts` holds Electron-internal contracts, never a daemon wire type. The one exception is `ShareDestination`, a twin of the daemon's `ShareDestinationSchema`.
- `main/agents/` holds one descriptor per CLI, and no other main file names a CLI; the daemon's twin is that CLI's `AdapterConfig`.
- Every show, restore and focus of a window goes through `headless.ts`. `toggleDevTools` and `closeWindow` act on `event.sender` only. `navigation-policy.ts` keeps the top frame on the renderer document (`URL.origin` is `null` for every `file:` URL).
- `stand-launch.ts` answers a stand's launch id only beside a `GENIRO_UI_USER_DATA` of its own; it grants nothing.
- `artifact-preview.ts` draws a page in a window that is never shown nor focusable, pinned to its one address, which opens no window and hands no link to the system browser, and the IPC seam refuses every call from it. A request the daemon gives up, or whose asking window reloads, closes or crashes, destroys the preview windows and starts no second one.
- Main's own failures go to the daemon's log (`reportMainLog`), never to stdout, which a Finder launch discards.

## Child processes

- `probe-env.ts` is the twin of the daemon's `child-env.ts`: a probe gets its own agent's credentials and never another's; a non-agent child gets `neutralEnv()`.
- Spawn a binary by bare name only through `resolve-binary.ts`: a Finder launch has launchd's minimal PATH. `login-shell-path.ts` keeps stdin on `/dev/null` and SIGKILLs at its deadline, or a `.zshrc` that reads stdin hangs daemon start and ⌘Q.
- `cli-detect.ts`: a `loggedIn` of `null` means unknown, never signed out. Every reading goes to the daemon and comes back as the daemon knows it (`account-readings-push.ts`), so every screen gives one reason. Main also sends one on every daemon start, stamped with when it began: the daemon holds queued messages until the first lands. Probe children share `CLI_PROBE_CONCURRENCY` slots; wrap only the child itself, never a wait on another probe.
- `cli-install.ts` runs only on the user's press. `cli-update-service.ts` owns every CLI update, one run per CLI. Neither trusts an exit code: an install succeeds only when detection's binary answers `--version`, and an update that exits cleanly on the old version while a newer one was known is waited for, then reported as failed.
- `reveal-path.ts`, `show-in-finder.ts` and `open-in-text-editor.ts` never launch a file's own app (`network-constraints.md`, item 3); the last refuses a folder.
- The practice folder is one fixed path under `<userData>`, compared with the folders in use under both that path and its resolved one, since the daemon records the resolved one. When it may go: `storage-split.md`.
- A new configuration's folder (`config-profile-dir.ts`, 0700) is always a new one: an existing folder is never reused, since a removed configuration leaves its login in it.
- Storage: main sizes only the names the daemon left `unclaimed`, each one path segment (`storageEntryNameSchema`). It clears only the window's HTTP and code caches, never its stored data: drafts and queued messages live there.

## Git

Every git call this app makes belongs to main; the daemon runs none.

- Switch with `git switch` behind a re-read dirty check, never `git checkout`, which reads a branch name as a pathspec and restores a file.
- `pullBranch` is stash, `git pull --ff-only`, stash pop; the pop runs on every path, a failed stash push aborts, and `pullStashIsOurs` checks both the moved ref and the subject.
- Read `git worktree list` only through `worktree-list.ts`; never parse git's translated error prose.

## Pull request states

- `pull-requests.ts` (`gh`, `glab`) fails closed: every ref comes back, with `pullRequest: null` and its reason (`access` with the fixing command, or `unread`: `rate-limit`, `failed`, `not-found`, `too-many`). Nothing unreadable is ever reported as open.
- **Which GitHub account** (`code-account-env.ts`): every `gh` call and git network command about a project asks the daemon first (`resolveCodeAccounts`), and a batch of pull requests is split by the answer. No answer reads as unread and refuses a merge; it never goes on as the active account. A new copy is fetched as the project of its card or schedule, not of the folder. A chosen account's `gh` is the one in its folder (`accountBinary`).
- **Merge watcher**: a card is reported merged only once none of its pull requests is open or unreadable, and only for a merge after its `lastDoneAt` (`endsCard`, twin of the daemon's `mergedSince`). The daemon moves the card.
- **States for team notes** (`pull-request-state-watcher.ts`): only those the daemon calls due.
- **Followed pull requests** (`pull-request-follow-watcher.ts`, a loop of its own): what the daemon calls due every 10 s, one host beside the others, at most 30 reads a minute over all of them. A host that refuses or fails is held on its own (`pull-request-follow-reader.ts`), and what is not read is not reported, so it stays due. It decides nothing: the daemon does (`daemon-pull-requests.md` → _Following_). The daemon is kept alive while one is followed (`daemon-keepalive.ts`).
- **Merging** (`pull-request-merge.ts`): the app's only write to a host, held to `network-constraints.md`, item 1. What it answers is a fresh reading after the command, never the exit code: `gh` exits 0 on a pull request merged before, and a command cut off may have merged. Until the host confirms, a second press is refused.
- What a check, a job or a merge status means is read in one place per host (`pull-request-github-checks.ts`, `pull-request-gitlab-checks.ts`), for the row and for following alike. A status not named there has not finished. GitLab's `MERGEABLE` can stand on a failed pipeline and `MANUAL` hides a failed job, so neither is ever read alone. A changed GraphQL selection for GitLab is measured again (`complexity`, limit 250 a query).
- `PullRequestInfo.landing` is null when the host did not answer it all; the row then says nothing rather than guessing.

## Task worktrees

`worktree-service.ts`. These are the rules that keep user work from being deleted.

- A worktree lives at `<userData>/worktrees/<taskId>` on branch `geniro/task-<id>`, derived from the id and never from a title. Pass `--` before the path.
- `<userData>/worktrees.json` is the only thing that authorizes a recursive delete. A row naming a path outside the worktrees directory (compared segment-wise) is dropped and nothing is removed for it. A folder in no repository gets no worktree and no row.
- Before removing one, confirm it against `git worktree list`; leave a row you cannot confirm alone.
- A deleted card's worktree goes only through `pruneDeletedCardWorktree`, which asks the daemon first: the board that asks may not know an agent works in it.
- `reapFinishedWorktrees` removes only worktrees whose work the daemon calls finished, asked again right before the removal. Never remove every clean worktree at launch, never act off a card's column or off a run settling.
- `settleWorktreeForTask` is the only path allowed to clear a dirty tree: `git add -A` and a commit onto the task's own branch first, hooks run, never skipped; if the commit fails, keep the worktree. A kept worktree's reason goes out in `kept` and the board shows it. The branch is never removed. The folder goes by a `git worktree remove` that looks once more by itself, so a file written after the commit keeps it, never by a recursive delete nor with `--force`, which skips that look: what git refuses is kept, with git's own word for it. Only while HEAD is the task's branch with no operation half done; a detached HEAD is kept.
- A worktree holding a repository of its own inside (a checked-out submodule, or one an agent cloned or started there, bare or in a gitignored folder too) is never removed: a commit records only a link to it (`holdsAnotherRepository`). Look for it on disk: git does not show one started in a folder it already tracks. Every one counts, a package manager's clone included, with no exception for one that looks reproducible: a tag may be local, `origin/x` may name a branch the remote deleted, a mirror may have been pushed to. The person removes such a folder.
- A registry row names whose it is: a task, a schedule fire or a chat of the user's Mac (`owner`). Each owner has its own answer to "is this finished" (`finished-oracles.ts`); without one the reaper keeps its rows.
- Whatever makes, commits or removes a card's worktree runs in its turn (`inWorktreeTurn`), the daemon asked inside it: every open client asks for the same collection. Never call one such export from inside another's turn: it would wait for itself.
- `removeWorktreeOnRequest` (the user's Remove press) also removes a clean worktree on any branch, never one on a detached HEAD, half way through an operation, with an open card, or whose repository moved. A directory the registry does not name goes only through `git worktree remove` without `--force`.
- `prepareWorktree` reuses the task's standing worktree, on whatever branch its agent moved it to when the registry names it; the row keeps the task's own branch. If the start is then refused, a reused one is left alone. Anything else not empty in the slot is refused. A removed worktree is never re-created.
- A NEW copy, a card's or a schedule run's, starts where `serverBaseOf` (`worktree-base.ts`) says (user decision 2026-12-29): from `origin`'s default branch, fetched right before, when the folder is on that branch or on `main`, `master` or `develop` and holds no commit of its own; from the folder's own HEAD on any other branch, detached, with a commit not pushed or one the default branch lacks, and without an `origin`. A server that fails or is silent for 15 s never fails a start: the copy starts from `origin/<branch>` as last fetched, and the log says why. The fetch leaves the folder's branch, files and `FETCH_HEAD` alone. Pass the base as a commit, never as `origin/<branch>`, which would become the new branch's upstream.
- `.worktreeinclude` files are copied only when untracked AND gitignored, never through a symlink nor over a file already there.
- A registry row is a task's or a fire's, a schedule's or a message's (`owner: 'schedule-fire'`; a message's fire id starts `msg-`): a function keyed by one never touches the other, and the reaper keeps fire rows without a fire oracle.
- The renderer never sends a folder: `startTaskRun` takes the card, and main reads from the daemon where it works (`GET /v1/tasks/:id/workplace`).
- A card that works in its folder's checkout gets no worktree and no registry row, so nothing here ever removes or commits in that folder. Main only counts its changed files (`countChangedFiles`, null when git could not say, never read as clean) and sends the answer with the start.

## Background loops

`BackgroundWork` (`background-work.ts`) is all of them, one part for the app and for a server: `index.ts` and `server/serve.ts` each make one and pass what differs. Add a loop there, never in either host, and to `stops()`, which both run on the way out. A renderer timer dies with the window. All are `unref`'d.

- **Autopilot** and **command center starts** decide nothing about capacity: the daemon enforces the cap and the breaker. A start posts the branch, never a folder; an attached card (`runAttached`) and one that works in the checkout (`checkout`) have neither: `daemon-projects-tasks.md` → _A card's run_. A refusal is ordinary: give back only the worktree this start made, and only when the daemon says no other start of the card holds it (`mayGiveBack`); when it cannot say, or never answered the start, keep it. A 409, a 5xx or a dropped connection is left for the next tick, unreported.
  - The autopilot's starts always run in `auto`. A worktree it cannot prepare, a checkout with uncommitted changes and a start refused for good (a 4xx other than 409) are reported (`cause`), and the daemon decides whether and when the card is handed out again.
  - A command center start names no approval of its own, so the user's default applies, never `auto`. A worktree that cannot be made and a refusal waiting will not change (a 4xx other than 409, and a checkout that is not free) are reported to `POST /v1/command-center/starts/:startId/failed`, which ends the request and wakes the manager.
- **Schedules**: `daemon-schedules.md`. **Messages that start chats**: `triggers-slack.md`. Both start through `fire-start.ts` and ask their own oracle through `finished-fires.ts`.
- **Agent-changed settings** (`app-settings.ts`): only `APP_SETTINGS_MASK` is pushed, never `cliPaths`, `daemonInspect` or `sharing`. A card's change is applied by the one window that wins it, compared key by key with the card's "was" value in one synchronous write, under the remote policy `updateSettings` has. Search by meaning goes first, through `searchModel.setEnabled`, and a failure there writes nothing. The window then sends the outcome as `card_report`, which the agent's call waits for.
- **Daemon keepalive** holds one authenticated socket while a project is armed, a schedule is enabled, Slack is set up, a plugin's schedule has a run ahead or an approved start waits, so the idle exit does not fire with every window closed. An unauthenticated client is not counted.
- **Keep awake** (`keep-awake.ts`) polls `GET /v1/agents/activity`, never a socket, which would hold the daemon off its idle exit. A failed reading never starts a hold; it never holds the display.

## Daemon supervision

`daemon-supervisor.ts`. `ensureDaemon()` is the one path that launch, `activate` and Retry take; `start()` joins an in-flight restart.

- A healthy daemon of a prior instance is adopted only after checking pid, `/health/check`, identity, `version` and the `entry` stamp (`mayAdopt`), the only "is this the current build" signal: the same path with a changed mtime or size is a rebuild, a different path (`pnpm daemon:dev`) is left alone.
- Replace a stale daemon only when it is not busy and its identity is re-confirmed; the check fails toward busy, because replacing one kills its agent children. A live pid that fails health or identity is refused, never signalled, and no second daemon starts. One exception: when its start time was read and proves the pid is another process now, only the pidfile is swept and a new daemon starts. An owned child that is already stopping is waited for first.
- The root `dev` script stays `turbo run dev --filter=@geniro/ui`, with the otherwise unused `@geniro/daemon` dependency: that is what rebuilds `dist/` before launch.
- Every spawned daemon gets `GENIRO_IDLE_EXIT_MS` and `GENIRO_SYSTEM_LOCALE`.
- On macOS the daemon starts through `/usr/sbin/taskpolicy -a`, which becomes the daemon (same pid): its main thread runs at an application's priority, what it starts stays ordinary. Only when `taskpolicy` surely never ran the daemon (it could not be spawned, or exited 64/66 with its own message and nothing from the daemon) is it started plainly, once; every later start of that app process is plain too.
- The pidfile's `pidStartedAtMs` is the kernel's start time (`ps lstart`, under the C locale on both sides), never `process.uptime()`: the pid ran `taskpolicy` before node. An older daemon wrote node's own, so the start `daemon.lock` records for that pid confirms identity too.
- An unexpected exit is respawned with a capped backoff; stop, restart, quit and idle are not. A migration failure (exit 78) changes the start: `apps/daemon/AGENTS.md` → _Migrations_. A start that compacts the database first waits `COMPACTING_START_TIMEOUT_MS`.
- Before signalling a daemon, write the cause to `daemon-stop-cause`, only for one seen serving: overwriting an unread `crash` would let the autopilot restart crash-cut cards unattended. Every exit the app did not end itself, and every daemon it had to SIGKILL after the grace, is recorded in `daemon-exit.json` for the next boot. A daemon that aborts after V8's out-of-memory line marks that record `outOfMemory`; no word of its stderr is written anywhere, since it can quote the user's files, and the next daemon is not spawned until an aborted one's stderr is read (at most `LAST_WORDS_WAIT_MS`).
- Closing the window on darwin hides it, because notification decisions live in the renderer. `before-quit` runs each step isolated (`quit-teardown.ts`).
- A quit and a reload first have the window write its edits (`unsaved-edits.ts`) and ask only over what could not be written. Nothing is torn down before the answer, a cancelled quit leaves the app whole, and `app.relaunch()` is called only once the quit goes through. A page's `beforeunload` alone would cancel either in silence.

## Terminal panel

- Main owns the node-pty shells. A session belongs to the WebContents that created it: only that one, from its top-level frame, may write, resize or kill it or receive its output.
- A window's shells are hung up on `destroyed`, `render-process-gone` and main-frame `did-navigate`, never `did-start-navigation`, which also fires for blocked navigations.
- The shell env drops only `GENIRO_` / `ELECTRON_` / `npm_` keys: it is the user's shell, so their credentials stay.
- Output is flow-controlled by `terminalAck`. Closing the panel hides it and never unmounts it.
- node-pty ships an N-API prebuild: never add it to `rebuild:native`. `build-mac.mjs` restores `spawn-helper`'s exec bit.

## LAN gateway

`main/remote/`. The hard rules are in `network-constraints.md` → _LAN gateway_, _Public tunnel_.

- Routing order: its own routes, `/v1/*` and `/health` proxied, `/ws` upgraded, then the bundle, all behind one path-traversal guard. A throw in the `request` or `upgrade` listener stops the gateway for every device, so an address is read only through `requestUrl`. The one unpaired `/v1` arm is `artifact-media-request.ts`, a twin of the daemon's shapes.
- Match the upgrade as `/ws` or `/ws/…`: engine.io requests the trailing slash, so an exact match breaks live streaming while every unit test passes.
- `daemon-proxy.ts` drops any client `x-geniro-via` and stamps `remote` on everything it forwards for a paired device (twin of the daemon's `auth/remote-marker.ts`). On a server an owner's session goes without it, unless the request itself says it is made for a phone of the owner's: the value `remote` only ever lowers rights.
- `pairing.ts` holds the code and the QR code's key, minted and spent together, and compares in constant time; `device-registry.ts` holds a device's sign-ins, one per address, stores only their token hashes (0600) and lets neither out. `remote-devices.json` keeps one row a sign-in in the shape older versions read, and `remote-sign-ins.json` the device and address such a version drops from a row when it writes, so going back to one and forward again loses no phone and no sign-in; keep it that way. The list alone decides who is paired. The sign-ins on public links are capped, those at home never. A write that fails is a 500, never a throw out of a listener. A record let in over SSH (`owner`, on a server) has more rights than a phone: it is never offered as "is this your iPhone?", never joined to or from, and never counted as old. Joining a device to another ends what it holds open first, since sockets are filed by device. Revoking a device, or stopping the gateway, destroys its upgraded sockets and event streams.
- `remote-routes.ts` answers through the same `ipc-registry.ts` table as IPC. `on*` channels are no-ops remotely except `onSettingsChanged`, `onDaemonStarting`, `onMachinesChanged` and `onKeptWorktreesChanged`, the last three heard on the gateway's event stream.
- The page is `no-store`, `/assets/*` are immutable. `serveStatic` answers a missing file 404; only a navigation falls back to `index.html`. Bodies go out through `stream.pipeline`, never `pipe`.
- Tunnel: the client is spawned with only `PATH` and `HOME`; the Host mask is derived from the URL it printed. An address is `open` only once `tunnel-public-probe.ts` saw it answer, or shown `unchecked` with a warning; every client started for one press shares a `TunnelStart`, and only a client still in `clients` may change the state. An expired tunnel ends as `error` and its client is ended with it, judged on the wall clock with two agreeing readings. Every address is masked in the log.

## Machines

`main/machines/`: other Geniros of the user's, each reached over SSH (`network-constraints.md`, item 13). Chats of this Mac that run there, and the code that goes with them (`main/machine-code/`): `machine-chats.md`.

- A kind of machine is one `MachineProvider` (add, wayTo, remove) in a folder of its own and one line of `machine-providers.ts`. Nothing outside that folder knows how the machine is reached (`machine-boundaries.spec.ts`): the life of a connection (`MachineConnection`) sees a `MachineWay` alone.
- `own-server/` has two ways in: a line of `geniro connect` and an address of the user's. A key of ours never enters main: the daemon puts it into an `ssh-agent` of its own for the start of one connection (`ssh-entry.ts`), and lends that to main alone. A key made for an add that then failed is deleted.
- An add is saved only once the whole way was taken: signed in, tunnel up, the Geniro there named. When the answer to a line is lost, the next connection asks the server which key it let in (`own-server.provider.ts` → `unheard`), so no key stays there unknown.
- Remove answers what it could not do there (`RemovedMachine`), with the exact command: "removed" and "removed from this Mac only" are never one result.
- Adding the server that is in the list already changes how it is entered and keeps its name and chats; the key before is taken back there and here.
- A machine is known by the `geniroId` it answered with when it was added, never by its address: SSH vouches for the machine, not for the Geniro behind the port. It is compared before a session is asked for and on every check.
- One tunnel per machine, a child of this app whose far side reads our stdin, so it ends with the app however that ends. `ssh` opens no port of this Mac: it listens on a socket in a 0700 folder.
- The window's port is the app's own (`machine-relay.ts`), the same every time, because the page's stored data belongs to an origin. Every connection asks who is at the other end before a byte of the window's goes there, and without a tunnel a page gets a waiting note and anything else is cut. So a session never reaches whatever took a port over. The other gateway holds its end: a connection it told of one launch of the daemon is cut, not carried on, once another runs (`toldOf` in `remote/gateway.ts`).
- `SSH_LIMITS` turns off what the user's ssh config shares by itself: agent, screen, ticket, forwarded ports. For an address of theirs the key and the route stay theirs too; with a key of ours their config is not read at all.
- A terminal of a machine is this Mac's `ssh` in a pty of ours, or in the user's own Terminal (`MachineWay.terminal`): it has a connection of its own, reads the key once and shares nothing with the tunnel. The service gives every line of ours in `authorized_keys` the rights of its version as it starts (`renewMacs`), so an older line learns a new right by an update alone.
- Another port of a machine's `localhost` is one more forwarding of its tunnel (`Tunnel.dial`), a socket in the same 0700 folder, made with the first connection to it. Only the browser of a chat there asks for one.
- Removing a machine aborts what is still under way (`Live.work`): every step checks the signal after its wait, before it saves, stores or opens anything, and a session it was about to store is forgotten with the machine.
- What a machine answers goes through `machine-answers.ts`; no word of it becomes part of a command.
- Main tells and asks its own windows alone, through `ownWindows()` (`own-windows.ts`), never `BrowserWindow.getAllWindows()`.
- Each window has a partition of its own, no preload and no way to open a window but through the shared guards: it is a page of another computer, never this app's renderer.
- A session is an owner's device of that server, made over SSH when there is none that still counts. The window's is the cookie of the machine's own partition (`persist:machine-<id>`), cleared when the machine is removed; the daemon gets it in memory, for the chats that run there, and only while a machine answers.
- Only a protocol outside what this app speaks makes a machine `needs-update`; a different version opens.
- A machine behind this app is asked to update (`machine-update.ts`): by the machine's own word it comes in, waits for an agent at work, failed once, or is off. The Mac keeps none of it, so nothing is asked of a machine twice that it already refused.

## Geniro without a window

`apps/ui/src/server/`, a second build (`vite.server.config.mts` → `out/server/index.js`, run by plain Node; `scripts/build-server.mjs` packs it for Linux). It supervises the daemon and serves the gateway with the same code as the app.

- `server/electron.ts` stands in for `electron`: only what the shared code reads. A main-process module the server reaches must not need more of Electron than it has; what needs a screen answers a refusal that says so.
- What the daemon is told of the settings comes from one module for both (`settings-pushes.ts`), and the work with no window open from another (_Background loops_).
- No board may ever be open on a server, so there `BackgroundWork` also collects the worktree of a card just finished, and all of them by the hour. On a Mac the open board and a launch do.
- `connect/`: `geniro connect`, `accept` and `devices`. The service alone writes `authorized_keys`, through `control.ts`. One line at a time, kept in memory: a restart closes it. The service signs a removed Mac out as well as taking its key.
- `updates.ts` asks the root service of `scripts/server/` for a newer version and never touches the program itself; the two agree on a file each (`/var/lib/geniro`). The installer it runs asks this service to make way (`geniro give-way`) right before the restart: the answer that no agent works and the end of the daemon are one step, so no turn starts between them.
- `data-lock.ts` holds `<data>/server.lock` for the life of the process, taken before anything there is read or written: a second Geniro names the folder and leaves. The lock is SQLite's, so a killed process leaves none behind.
- `server/imports.spec.ts` walks what the server imports and fails on a name `server/electron.ts` lacks.
- Every channel keeps its `RemotePolicy`. `denyGuests` marks one refused to a paired device and answered to the owner of a server; `denyRemotely` stays refused to both. An owner never makes a request valid that its schema refuses.
- It never exits for want of clients, and stops the daemon with the cause `restart`, so a turn it cut off goes on after the start.
- In the renderer: `isRemoteRuntime()` says the page is not in Electron, `isGuestDevice()` that it lacks the owner's rights, `serverName()` that Geniro has no Mac under it. Ask the one the branch is about.
- Words that name "your Mac" stay as written in the source: the build wraps them (`scripts/host-text.ts`), and a server's page puts the machine's name there. Specs and Storybook have no such wrap.

## App updates

`updater.ts` reads the feed, `update-installer.ts` stages and swaps, `update-service.ts` holds the policy and state. electron-updater is not used.

- Nothing installs unasked: the check may be automatic, the download needs a press.
- Never replace the running bundle: stage beside the app and swap from `will-quit` as two renames. The old bundle is moved aside, never deleted first; a failed second rename restores it. The swap records its outcome (`updates/last-attempt.json`), and the next launch shows a failed one.
- `ready` is an ending: a check never replaces it. Every phase still at work has a deadline that aborts it and disowns a late answer.
- A release without `SHA256SUMS.txt` is refused.
- Every `rm` runs inside `withoutAsar`: under Electron `fs.rm` walks into an `app.asar` and never returns. `sweepUpdateDebris` matches only the names this code writes.
- Channels: every profile is on Stable until the user picks Beta; pre-releases only on Beta, ordered by semver. An app running a beta takes a stable only when its `release.json` names a contained beta at or above its own version; otherwise it stays (`heldBeta`) and never installs an older version.
- When the API's anonymous limit is spent, the check reads `github.com` instead: on Stable the latest release's checksum file, on Beta the tag feed (`releases.atom`). That feed also lists tags whose release is a draft or was deleted, so a version counts only once its own `SHA256SUMS.txt` answers, and a feed that settles nothing keeps the refusal.
- Only a 404 says a release lacks a file. A `release.json` or `SHA256SUMS.txt` that fails any other way, or cannot be parsed, fails the check: never "up to date" over a newer release nobody could judge.
- An automatic check that fails is silent but for `lastFailure`; only a pressed check turns the phase to `error`. A failure is classified once (`shared/update-failure.ts`).
- `canInstall` is asked of the filesystem on each use; a translocated, read-only or other-account install gets the `brew upgrade` sentence.

## Security

- **A git read runs no program the folder's own config names** (`git-safe-config.ts`). Every read-side git call takes `readSafeConfig`, or `READ_CONFIG` when it touches refs alone or runs in a git folder of its own without the repository's config (`code-stamp.ts`), **and** `env: gitReadEnv()`, which keeps git from fetching. A new `git diff` also takes `SAFE_DIFF` and `--ignore-submodules=dirty`. A repository's filter or config hook whose name `-c` cannot address is refused, and a git directory that is plain files of another repository is not read as one. Calls that only list worktrees or name refs, paths and ignored files may stay on `SAFE_CONFIG`. Actions (switch, pull, stash, a new copy's fetch and checkout, the worktree commit) keep the repository's filters and hooks and may fetch; whatever of them rewrites the working tree gets minutes, never the chip's five seconds, since cut off it leaves files of two branches. The stash list is shared by every worktree: put work back by its commit id, never by `stash pop`.
- **The renderer has no network beyond loopback, the artifact CDNs and the sites of approved plugins**, WebRTC included (`network-lockdown.ts`). Three measures, all needed: `disable_non_proxied_udp`, an allow-list proxy on `session.defaultSession` (`ARTIFACT_CDN_HOSTS` always, a plugin's site when the daemon says so: `plugin-site-admission.ts`) that also refuses a `CONNECT` without a `User-Agent` (WebRTC's), with the black hole as its fallback, and `host-resolver-rules` mapping every name but loopback to NOTFOUND (the CDN list is the twin of the daemon's `ARTIFACT_PAGE_CSP`). Anything new that loads a remote host through Chromium fails to resolve, deliberately.
- **The in-app browser** (`browser/`) is the one exception. Every tab's session is made by `configureBrowserSession`, which awaits the loopback egress proxy of the computer the chat works on (`BrowserProxies`, asked of the daemon as the session is made: while nobody can say, no tab opens) before anything loads, denies every permission and sends downloads to `~/Downloads`. Never create a browser session outside it, and never hand its open proxy to `session.defaultSession` or the main window. The proxy refuses an origin-form request, so a page cannot use it as a relay.

### Browser tabs

- A focused page keeps every key it is given, so the chords the window hears through `keydown` are also hidden rows of the menu (`PAGE_CHORD_SHORTCUTS`): the page gets them first, and what it leaves reaches the main window as `onMenuChord`, brought forward when a browser's own window had the keyboard.
- Tab ids carry a random part of their own per chat and launch, so an id in an older message never names a newer tab.
- Tabs are `WebContentsView`s over the renderer's placeholder (`browserSetBounds`), moved into the pop-out without reloading. A view paints over the renderer, so the renderer swaps it for a still while an overlay is open; for a tooltip it is only held aside, since a view taken off its window loses the page's keyboard.
- How agents may drive tabs (`browser-agent.ts`), and what they may open: `network-constraints.md`, item 8. A page's popup becomes a tab guarded by the operation on its opener, or on the tab that one came from (`operationOf`): always when an agent caused it, for a blank one the user's page opened until its first web page, and never once the user types an address in it. A page that sends another tab on through its window handle or name is guarded too, by the navigation's `initiator`.
- Reload and Force Reload are the app's own (`window-reload.ts`), never Electron's roles, which reload the window and end its terminals. Main knows which pane the user is in (`panesInUse`: the renderer's `use-pane-in-use.ts`, and a page's own `focus`): Reload is then for its page, and a tab an agent opens stays behind theirs.
- The pane's bounds arrive in CSS pixels and are placed in window points, multiplied by the window's zoom factor (`setBounds`).
- A page's `alert` or `confirm` stops its every script, so one opened under an agent's operation is dismissed at once and named in the answer (`closeDialog`), its text only for an approved site; outside one, or under a `browser_wait_for` that only watches, it is the user's. The commands that end an operation have a second to answer, so Stop frees a tab whose page answers nothing.
- `beforeunload` asks the user "Leave this page?", never while an agent drives the tab: then the guard wins, unless the call was `browser_navigate` with `force: true`.
- `browser_navigate` reports success only on a main-frame commit seen during the call. A plain-http site the proxy could not reach commits too, as the proxy's own 502 (`proxyConnectFailure`): that is a failure with its cause, for the tab's `error` as well; a site's own 4xx or 5xx is a page. An https site it could not reach fails as Chromium's one `ERR_TUNNEL_CONNECTION_FAILED`, so the cause comes from the proxy's `tunnelFailure`. A bad certificate is the tab's `error` only for the main frame. A tab's `error` is cleared only by the next commit, `loadUrl` or `reload`, never by `did-finish-load`, which Chromium's error page fires too.
- A tab is made with `backgroundThrottling: false`, and a popup's contents, made by Electron, is told so in `openPopup`: after five minutes hidden Chromium wakes chained timers once a minute. A hidden tab therefore reads `visibilityState` as `visible`.
- A `browser_wait_for` on text alone only watches (`AgentOp.observes`): it holds no navigation and leaves sign-in prompts and `beforeunload` to the user. It never stands in for the operation that opened the tab or sends it on, whose guard stays (`drivingOp`). One with an `expression` runs agent code, so it is guarded as `browser_evaluate` is, and its answer waits for a load that code began.
- Every other operation checks the tab's host before and after each debugger command (`refuseUnread`): Chromium holds a command while a page loads and runs it in the next one. `browser_evaluate` also names its document's `uniqueContextId`. `browser_tabs` lists a tab the chat may not read by its label and host alone.
- A wait reads one document, never "the tab": `page-documents.ts` keeps the script contexts Chromium reports, the wait checks the host of the main frame's context and sends each command with that context's `uniqueContextId`, which dies with the document. A blank window's host is its opener's, a sandboxed page's is its address's, and a page of an unknown host is read, or named with its address and title, only where every host is approved. `browser_console` shows a line only when the document or frame that wrote it is on an approved host, and counts the rest.
- Giving a wait up (Stop, `browser_cancel`, the asking window reloading, closing, crashing or losing the daemon) stops the tab's load only when the one under way is a load the page began during the wait (`AgentOp.stopsLoad`): any other load is the user's.
- Chromium acknowledges input sent before a page's first paint and drops it, so input waits for `drawn`, and a tab off screen takes the pane's size. A page off every window draws again only the first time it is told it is in view, so an input leaves it told (`toldInView`) until the tab is shown.
- An operation that runs out of time says whether its input had already left for the page (`AgentOp.sent`), so an agent never repeats a press that may have worked; a `browser_open` keeps and names the tab it made.
