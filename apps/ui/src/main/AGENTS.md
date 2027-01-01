# apps/ui — main process

The Electron main process (`apps/ui/src/main/`). What reaches the network and its limits: `.claude/rules/network-constraints.md`.

These areas have a rule in `.claude/rules/` that loads with their files; on Codex open it first:

- Pull request states, following and merging: `main-pull-requests.md`
- Task worktrees and the loops that start runs: `main-worktrees.md`.
- Daemon supervision, keepalive, keep awake and quitting: `main-daemon.md`
- LAN gateway and tunnel: `lan-gateway.md`
- Other Geniros of the user's, over SSH: `main-machines.md`; chats of this Mac there: `machine-chats.md`
- Geniro without a window, on a server: `headless-server.md`
- App updates: `main-updates.md`
- In-app browser tabs: `main-browser.md`
- Settings file, its migrations and what is pushed to the daemon: `settings-keys.md`
- System notifications: `ui-chat-list.md`

## IPC and windows

- The renderer is the untrusted side: every IPC argument is validated against its zod schema (`ipc-schemas.ts`) before main acts on it.
- Every channel declares a `RemotePolicy` in `ipc-registry.ts`: `ALLOW_REMOTELY`, `allowRemotelyRedacted`, `allowRemotelyExceptFields` or `denyRemotely`. Use allow only for a handler that never reads its event. A channel that takes a folder and is not denied asks whose folder it is, in `refuseRemoteArgs` or in its handler (`lan-gateway.md`).
- `shared/contracts.ts` holds Electron-internal contracts, never a daemon wire type. The one exception is `ShareDestination`, a twin of the daemon's `ShareDestinationSchema`.
- `main/agents/` holds one descriptor per CLI, and no other main file names a CLI; the daemon's twin is that CLI's `AdapterConfig`.
- Every show, restore and focus of a window goes through `headless.ts`. `toggleDevTools` and `closeWindow` act on `event.sender` only.
- `artifact-preview.ts` draws a page in a window that is never shown nor focusable, opens no window and hands no link to the system browser, and the IPC seam refuses every call from it.
- Main's own failures go to the daemon's log (`reportMainLog`), never to stdout, which a Finder launch discards.

## Child processes

- `probe-env.ts` is the twin of the daemon's `child-env.ts`: a probe gets its own agent's credentials and never another's; a non-agent child gets `neutralEnv()`.
- Spawn a binary by bare name only through `resolve-binary.ts`: a Finder launch has launchd's minimal PATH.
- `gh` and `glab` run only through `runCli` (`cli-run.ts`), each leading a group of its own, and what is left of the group is killed once the program has exited: a `security` whose Keychain does not answer would else stay for good. One past its deadline is answered at once and asked with SIGTERM until it exits, never killed: `gh` ignores that while it renews its login, and killed then it loses it.
- `cli-detect.ts`: every reading goes to the daemon and comes back as the daemon knows it (`account-readings-push.ts`), so every screen gives one reason. Wrap only the child itself in a probe slot, never a wait on another probe.
- `cli-install.ts` runs only on the user's press. `cli-update-service.ts` owns every CLI update, one run per CLI.
- `reveal-path.ts`, `show-in-finder.ts` and `open-in-text-editor.ts` never launch a file's own app (`network-constraints.md`, item 3).
- A new configuration's folder (`config-profile-dir.ts`, 0700) is always a new one: an existing folder is never reused, since a removed configuration leaves its login in it.
- Storage clears only the window's HTTP and code caches, never its stored data: drafts and queued messages live there.

## Git

Every git call this app makes belongs to main; the daemon runs none. A background loop lives here too, because a renderer timer dies with the window; every one is `unref`'d. They are all in `BackgroundWork` (`background-work.ts`), one part for the app and for a server: `index.ts` and `server/serve.ts` each make one and pass what differs. Add a loop there, never in either host, and to `stops()`, which both run on the way out.

- Switch with `git switch` behind a re-read dirty check, never `git checkout`, which reads a branch name as a pathspec and restores a file.
- Read `git worktree list` only through `worktree-list.ts`; never parse git's translated error prose.

## Terminal panel

- A window's shells are hung up on main-frame `did-navigate`, never `did-start-navigation`, which also fires for blocked navigations.
- Closing the panel hides it and never unmounts it.
- node-pty ships an N-API prebuild: never add it to `rebuild:native`.

## Security

- **A git read runs no program the folder's own config names** (`git-safe-config.ts`). Every read-side git call takes `readSafeConfig`, or `READ_CONFIG` when it touches refs alone or runs in a git folder of its own without the repository's config (`code-stamp.ts`), **and** `env: gitReadEnv()`, which keeps git from fetching. A new `git diff` also takes `SAFE_DIFF` and `--ignore-submodules=dirty`. Calls that only list worktrees or name refs, paths and ignored files may stay on `SAFE_CONFIG`. Actions (switch, pull, stash, a new copy's fetch and checkout, the worktree commit) keep the repository's filters and hooks and may fetch; whatever of them rewrites the working tree gets minutes, never the chip's five seconds, since cut off it leaves files of two branches. The stash list is shared by every worktree: put work back by its commit id, never by `stash pop`.
- **The renderer has no network beyond loopback, the artifact CDNs and the sites of approved plugins**, WebRTC included (`network-lockdown.ts`). Three measures, all needed: `disable_non_proxied_udp`, an allow-list proxy on `session.defaultSession` that also refuses a `CONNECT` without a `User-Agent` (WebRTC's), and `host-resolver-rules` mapping every name but loopback to NOTFOUND (the CDN list is the twin of the daemon's `ARTIFACT_PAGE_CSP`). Anything new that loads a remote host through Chromium fails to resolve, deliberately.
- **The in-app browser** (`browser/`) is the one exception. Every tab's session is made by `configureBrowserSession`, which awaits the egress proxy of the computer the chat works on (`BrowserProxies`, asked of the daemon as the session is made: while nobody can say, no tab opens). Never create a browser session outside it, and never hand its open proxy to `session.defaultSession` or the main window.
