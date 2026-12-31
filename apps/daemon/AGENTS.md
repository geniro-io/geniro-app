# apps/daemon

The NestJS loopback daemon the Electron UI spawns and supervises: CLI agent execution, teams and the call runtime, geniro's own MCP endpoint, the tasks board, stats and diagnostics. This file keeps what holds for every daemon change; each area's invariants are a rule, and `docs/code-map.md` says which rule and files a task needs.

## Boot and shutdown

- `environments/`: prod is the base, dev spreads prod, test spreads dev. `GENIRO_USER_DATA`, `GENIRO_PORT`, `GENIRO_IDLE_EXIT_MS` and `GENIRO_SPEND_POLL_FLOOR_MS` bypass `getEnv`, which boolean-coerces. `host` is a constant, never an env knob.
- One daemon per userData dir (`instance-lock.ts`). Takeover of a stale lock is rename-then-recheck, never delete-then-claim. The lock and the pidfile are released on Nest's shutdown hook, only after `ProcessRegistry.drain` and `AgentSessionRegistry.closeAll` have resolved.
- Shutdown is Nest-owned (`enableShutdownHooks`); do not add signal handling to `main.ts`.
- `utils/process-identity.ts` is the one answer to "is pid N still the process I recorded". Never act on a bare `kill(pid, 0)`: a recycled pid is a stranger.
- Idle self-exit needs no WS client AND no in-flight or off-turn work, and is off unless `GENIRO_IDLE_EXIT_MS` is set (only `DaemonSupervisor` sets it). `GET /v1/agents/activity`, on which Electron main keeps the Mac awake, is deliberately narrower: a run counts until every turn it has in flight is blocked on the user (one member's card leaves the others working), a monitor or a command action counts, a command left running counts only for an hour after its run's last use, and a followed pull request whose checks run or whose answer is settling counts for the time `PullRequestFollowService` allows it.
- `crash-guards.ts` installs before Nest: an uncaught exception writes `daemon-crashed` and `daemon-last-error.json` (secrets masked), then SIGTERMs itself. A failed write to its own stdout or stderr is not one (`guardOutputStreams`): the daemon outlives the app that holds those pipes. Keep it latched (`shuttingDown`) and every handler body non-throwing: Nest runs hooks inside its SIGTERM listener, so a throwing hook re-enters.
- Node's timers count through a macOS sleep. A silence, idle or waiting deadline uses `awakeTimeout` (`utils/sleep-watch.ts`); a deadline that names an instant (a usage-limit reset, a retry) stays on `setTimeout`.
- Stranded work is closed before listen (`StrandedWorkReconcileService`), reading only runs whose newest seq differs from `Run.reconciledThroughSeq`. Only a run left with nothing open gets the new mark; one a pass failed on, or whose monitor end still waits for its delivery, is read again next launch. Work cut off by an update or a restart is continued after listen; a crashed team run is held for the user (`daemon-teams-passes.md` → _Restart continuation_).
- A call token is minted once per RUN, only through `CallTokenRegistry.ensure`: a kept CLI process presents the token it spawned with, so a re-mint locks it out with silent 403s.

## Database

- better-sqlite3 is synchronous: every statement, and a chain of them, holds the event loop.
  - A request path never reads a whole run's payloads: it reads a kind through its index (`KIND_ROWS_ORDER`), a promoted column, or `RunKindRowsCache`. Ordered by `seq` alone SQLite walks every row of the run.
  - A read repeated for each call or conversation of a page is one statement, never one per call. A chain of reads, a large fold and a long map yield (`utils/event-loop-slices.ts`), never through a bare `setImmediate`: a request needs several turns, so one turn between slices keeps it waiting through several of them. One no batching can cut: `daemon-module-structure.md` → _Queries_.
  - A whole-run read walks `ItemDao.seqWindows`. A fold that searches a run's rows per turn or per call is quadratic on a long thread: group or index the rows once (`utils/lane-rows.ts`, `failure-retry.ts`).
  - A run row carries its team copies, hundreds of KB each: read only the fields needed, or `RunDao.rowsInOrder`.
- `BoundSqliteConnection` binds values instead of pasting them into SQL, and `GeniroEntityManager` clears its unit of work when a flush fails. Never swap back to the stock driver or manager. `insertMany` is for specs, in chunks.
- WAL is on: copying `geniro.db` needs `geniro.db-wal` too.
- A slow statement is logged by its shape only, never a value (`db/slow-statement-log.ts`); keep the timing at the Kysely driver, since the ORM's own threshold never sees a Kysely query.
- A write a run's event chain loses goes to `WriteFailureNotices`, one `Not saved` warning per burst; the next boot closes the members and calls it left `running` in an ended team run (`closeStrayMembers`), keeping the run's own status.

## Specs

- `src/__tests__/setup.ts` gives each file a fresh module registry, so a `vi.mock` reaches every module the file loads. What a file must put back, and time limits: root `AGENTS.md` → _Testing conventions_.
- A `*.boot.spec.ts` boots the real daemon (`src/__tests__/boot-daemon.ts`) from a copy of it and the workspace packages that `src/__tests__/compiled-daemon.ts` compiles once per run, before the first such spec and never from `dist/`. It mounts no API docs (`GENIRO_API_DOCS=0`) unless the spec passes `apiDocs`. A booted daemon builds the OpenAPI document on the first request for it, not at boot, so a broken document fails that request and logs why.

- A spec never bounds elapsed time, which a busy machine stretches. Order a wait with `src/__tests__/frozen-clock.ts` or a double that answers when the test says, and bound synchronous work by `src/__tests__/cpu-time.ts`. A hook that seeds, boots or stops a daemon uses `beforeAllDaemon` and its siblings, so no wait in it is unbounded.

## Seeding

Scenarios and the command: `scripts/stand/README.md`. Seeders live in `src/db/seeders/`, dev only: excluded from the build, and `SeedManager` is registered in the seed entry point, never in `mikro-orm.config.ts`.

- It refuses a real profile; `GENIRO_SEED_FORCE=1` overrides.
- Seeds are idempotent and delete only fixture rows: ids starting `seed-fixture-`, the few fixed UUID runs, and rows keyed by a fixture run, project or epic. Never `deleteAll`. Keep the `em.clear()` at the end of `clearFixtureRuns`.
- Runtime-owned tables get rows only for the seed's own runs, as the live writers would write them; a `usage_activity` row is never deleted, except by `readme`, `team-results` and `team-analysis-runs`, which replace the history they wrote themselves.
- A seeded board project is written only through `writeBoardProject`, into a folder of its own, so no worktree is cut from the checkout the stand runs from. The `readme` world is the exception (`/tmp/acme`).
- It stamps only the runs it wrote as the profile's own, never another run that was already unstamped (`seedAsOwnRuns`), and drops the previous daemon's stop note, or a boot would continue a fixture with a real CLI. A run that must read as working is stamped with another profile's id, which no boot touches (`stand-epics.ts`).

## Whose runs these are

- A profile's id is the one `profile_identity` row (`ProfileIdentityService`, the one place these rules live). A real profile's boot stamps every unstamped run as its own (user decision); every run created after carries `Run.profileId`.
- Only runs stamped with it are reconciled, continued, held, woken, have their cards put back or are given a turn. Any other is left exactly as it was: its turn, and every change of its members' settings or pool slot, is refused `409 RUN_FROM_ANOTHER_PROFILE`, so its CLI sessions are never resumed in that profile's folders. A new path that starts or wakes a run asks this first.
- The command center writes into its manager chat only through `CommandCenterService.ownedManagerRunId` / `ownsManager`.
- On a stand (`GENIRO_STAND`) no boot stamps anything it finds, and a database created under another folder gets an id of its own, so every run in it is foreign. A real profile never checks the folder: moving it keeps its runs.
- Known limit (user decision): the renderer reads a copied `running` run as working, so the refusal shows only after Stop.

## Migrations

`v1/migrations`: one journaled runner for what the additive schema sync cannot express.

- `main.ts` runs it after the stranded-child reaper and BEFORE `orm.schema.update`, explicitly, never from a lifecycle hook, which fires after the sync.
- The registry (`utils/migration-registry.ts`) is append-only; an id (`NNNN-kebab-name`) is never reused or renamed once shipped.
- Every `database` step of a launch shares ONE transaction and is metadata-only DDL through the builder. Each does nothing when its source is missing: a new profile runs them before the sync has built anything. Never copy or rewrite the whole database, which is gigabytes.
- A `library` step (0009) moves files and rows together: right after the schema sync, before listen (`agents-library.md` → _Migration 0009_).
- A `files` step runs after the commit, is idempotent, and backs up every file it rewrites first (`backup(path)`).
- A rename leaves indexes under their old names, and the sync would rebuild them outside the transaction: the step drops and recreates them under the derived names, or, on a table too large for the start deadline, the entity keeps the old name explicitly.
- Before each step the daemon prints `GENIRO_DAEMON_MIGRATING` (twin: the UI's `daemon-pidfile.ts`), which extends the supervisor's start deadline. A failure writes `migration-error.json` and exits `MIGRATION_FAILED_EXIT_CODE`; the supervisor shows it and does not respawn.
- `pnpm --filter @geniro/daemon migrate:down <id>` is dev only and refuses a profile a daemon runs on.
- A new one-shot step goes in the registry. Only a pass over every run's rows that cannot fit the start deadline runs off the ready path behind a versioned marker.

## Storage

`v1/storage` (Settings → Storage, `DesktopOnlyGuard`).

- Every path it deletes is the data folder joined with a name it listed itself; no route takes a path. One clean-up at a time (`STORAGE_BUSY`).
- Archived chats go only through `ChatService.sweepArchivedBefore`, the one teardown path, with the cutoff the client was shown posted back; each run is re-read against it right before its purge. A request that names no cutoff is refused (`STORAGE_CUTOFF_REQUIRED`), never read as all of them, and `sweep-archived` takes 1 to 3650 days, never 0.
- A running daemon never compacts: the route writes a marker (refused while an agent works), and the next start runs `VACUUM` before listen, removing the marker first, so a crash is not repeated on every start. Both ends refuse a disk with less than twice the database's size free.
- Orphans count soft-deleted rows as existing and must be older than `ORPHAN_MIN_AGE_MS`. Inside a live card's folder only an old file is taken that neither the card's file list names nor its description or report shows (`cardTextShows`). A `settings.json.corrupt-*` copy is never a leftover: it is the only copy of what the file held.

## Diagnostics

- Debug lines go to the `debug` room, never a broadcast. `payload-preview` masks the whole payload when two windows disagree; never show a cut secret prefix.
- A UI freeze record is a closed schema (`UiFreezeRecordSchema`); what it holds and its limits: `storage-split.md` → UI freezes.

## Handoff and sign-in

- `v1/handoff` resolves and never runs; never reintroduce a PTY mirror. For a chat on a machine the machine resolves it, and answers the `geniro continue` that runs it there: the sign-in stays on it (`…/launch`, its main alone). `configDir` travels as env. `shell-line.ts` / `open-terminal.ts` are twins. codex uses `fork` while geniro's process may hold the thread.
- `v1/auth` sign-in runs under `/usr/bin/script`; the reap re-confirms each child before killing its group.
- `AccountSignIns` (`v1/agents`) is the one record of each account's login, in memory only. The newest evidence wins, judged by when it was taken. Once a refused turn contradicts a status reading, later status readings no longer free the account until a turn or a sign-in does (`statusDoubted`). What a run needs signed in is answered from what is already known (`ui-chats-cards.md` → _The dock above the composer_).
- claude answers "not logged in" both for a missing Keychain item and for one macOS refuses, so a refused turn asks `SavedLoginService`: `security find-generic-password` with its stdout thrown away, never polled, reading only its exit status: 0 is handed over, 44 is no such login, anything else is macOS refusing it. A sign-in for an unreadable account opens no browser.
- A sign-in with its browser on another computer (`browser: 'elsewhere'`): the CLI's page is kept through `BROWSER`, and what the browser brought back goes to the CLI's own port here, on whichever loopback address it listens.
- An error with `recovery: 'cli-login'` names the account its own turn ran on.

## Importing CLI conversations

- Every adapter applies the session query itself or declares `contentSearchUnavailableReason`, and states its bounds in `partialReason`.
- cursor sessions are listed under a throwaway profile and imported as a COPY. The import is prepared before the run row exists.
- An imported chat settles `completed`, announced as `restored` with `noTerminalItem`, so it earns no unread mark. Commands still open in it are closed without reading the process table: they were started outside Geniro.

## Daemon endpoints

The OpenAPI document at `/swagger-api` is authoritative for every route and shape.

- Binds `127.0.0.1` only, preferred port `47615`, falling back to a free one.
- Auth by prefix (`auth/token.guard.ts`): every route needs the launch token except the public prefixes `/health`, `/v1/artifacts` and `/v1/plugin-pages` (matched at segment boundaries) and two exact paths, `/v1/mcp/oauth/callback` and `/v1/slack/oauth/callback`, whose single-use `state` is the credential.
- `/api/v1` (`v1/external-api/`) needs the launch token and `x-geniro-key`, which only this Geniro's own gate writes; it takes no work on trust from it but the key's id, name and right. What it answers is a promise to programs outside: a field or address may be added, never changed or dropped (`external-api.promise.spec.ts`). `network-constraints.md` → _Programs with an access key_.
- `/v1/artifacts` and `/v1/plugin-pages` are gated by a 256-bit key of their own in the URL, per artifact and per page, because an iframe cannot send a header: compared in constant time, one uniform 404 for every failure, `Referrer-Policy: no-referrer`. Never put the launch token in a URL.
- `daemon.json` holds a second token beside the launch token. A route under `MainOnlyGuard` asks for it in `x-geniro-main`: Electron main reads it, and no window, device or server's page is ever given it. The keys of the user's machines are lent by it.
- `/ws` bypasses Nest guards, so every gateway authenticates through the one `enforceWsHandshakeAuth` (`auth/ws-auth.ts`).
- `/v1/mcp/<runId>/<nodeId>[/<conversationId>]` takes that node's own call token, revoked at run teardown, or the launch token. No other route accepts a call token.
- `GENIRO_STAND=1` is stripped from every agent's env, and a packaged app never passes it to its daemon. `GENIRO_SPEND_POLL_FLOOR_MS` is for a dev stand only.

When adding or changing a route:

- Declare static segments before `:param` routes; the reserved team slugs are `RESERVED_TEAM_SLUGS`.
- Take query filters through a Zod DTO, never a bare `@Query`: an absent value lists everything. A list `scope` is an enum, never a boolean.
- Text that reaches a spawned CLI refuses control characters by field: instructions refuse C0 other than tab, LF and CR (`CustomInstructionsSchema`; a NUL in argv makes `spawn` throw); `replyLanguage` is one clean line; member text and a stage's text refuse NUL only (`argvSafe`), because the same schema reads saved YAML; an MCP server name refuses every control character. `configDir` is snapshotted onto the run, travels as env, never argv, and must exist; a CLI without the mechanism refuses it (`CONFIG_DIR_UNSUPPORTED`), never runs on the default account instead.
- A mid-turn message is told to the CLI first and written only once delivered, else `409 RUN_BUSY`.
- An archived run refuses messages (`archivedAt`: `storage-split.md`).
- `PATCH /v1/tasks/:taskId` never accepts `runId`, `worktreePath` or `branch`. A status move is a database compare-and-set.
- `GET …/file` (`LocalFileService`): text only, never outside the run's or card's folders without the question and its one-time token, never Geniro's own data folder. `GET …/image` stays an image channel: the path is resolved to its real path before the stat, and the extension is checked again on that real path (a `.png` link to a key file is refused); regular file, size cap, URLs refused. Never widen the folders or drop the question for a paired device (`network-constraints.md` → _LAN gateway_).
- Retry refuses a working run, and one with no agent session once its agent has answered (but for a folder-trust press, or with a compaction's summary still owed), BEFORE closing its session. `shell-output` names a tool call, never a path.
- An unreadable `Run.teamSnapshot` is `409 TEAM_SNAPSHOT_UNREADABLE`, never re-frozen.
- `/ws` counts are announced on transitions, and every path that ends one announces it. A non-terminal status write carries the hold that stands (`ChatService.setRunStatus`), or a waiting turn reads as working. `run_status.status` is nullable: an activity announce asserts none. `task_changed` is a twin of the UI's `parseTaskChanged`.
- Destructive routes: every `DELETE` on a chat, team, team run, project (its tasks too), task, label instruction, task view or share; `sweep-archived`; `shares/revoke-all`; `stats/team-versions/restore` (the file is backed up first). `archive` cancels a running turn; `retry` closes the kept session; `shells/kill` and `processes/stop` signal processes, the latter explicit pids only, refusing the whole request when one is outside the run's detached set; the MCP config routes write the user's own CLI config. `DELETE /v1/groups/:groupId` only releases what it held, and `DELETE …/files/:attachmentId` drops a reference, never the user's own file.