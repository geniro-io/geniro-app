# apps/daemon

The NestJS loopback daemon the Electron UI spawns and supervises: CLI agent execution, teams and the call runtime, geniro's own MCP endpoint, the tasks board, stats and diagnostics. This file keeps what holds for every daemon change; each area's invariants are a rule, and `docs/code-map.md` says which rule and files a task needs. Areas whose rule is easy to miss: `daemon-migrations.md`, `daemon-seeding.md`, `daemon-storage.md`, `daemon-sign-in.md`.

## Boot and shutdown

- `host` is a constant, never an env knob.
- One daemon per userData dir (`instance-lock.ts`). Takeover of a stale lock is rename-then-recheck, never delete-then-claim.
- Shutdown is Nest-owned (`enableShutdownHooks`); do not add signal handling to `main.ts`.
- `utils/process-identity.ts` is the one answer to "is pid N still the process I recorded". Never act on a bare `kill(pid, 0)`: a recycled pid is a stranger.
- Idle self-exit needs no client, no in-flight and no off-turn work. `GET /v1/agents/activity`, on which Electron main keeps the Mac awake, is deliberately narrower: a run whose every turn is blocked on the user does not count.
- `crash-guards.ts` installs before Nest. A failed write to its own stdout or stderr is no uncaught exception (`guardOutputStreams`): the daemon outlives the app that holds those pipes. Keep it latched (`shuttingDown`) and every handler body non-throwing: Nest runs hooks inside its SIGTERM listener, so a throwing hook re-enters.
- Node's timers count through a macOS sleep. A silence, idle or waiting deadline uses `awakeTimeout` (`utils/sleep-watch.ts`); a deadline that names an instant (a usage-limit reset, a retry) stays on `setTimeout`.
- A crashed team run is held for the user (`daemon-teams-passes.md` → _Restart continuation_).
- A call token is minted once per RUN, only through `CallTokenRegistry.ensure`: a kept CLI process presents the token it spawned with, so a re-mint locks it out with silent 403s.

## Child processes

- Never un-strip a name `buildChildEnv` (`utils/child-env.ts`) removes: an inherited user credential must not reach another CLI's child. The kill guard is added last (`utils/child-kill-guard.ts`; `daemon-run-processes.md` → _Kill guard_).
- Every child process the daemon spawns registers with `ProcessRegistry`, and every detached group is recorded in the child journal; never spawn an unmanaged child. The resident owners (`AgentSessionRegistry`, `EmbeddingProcessService`, `SpeechProcessService`, `McpServerProcesses`) stay out of the registry, never out of the journal, and close what they own on shutdown. The reaper never kills on a pid alone: it re-confirms identity through `utils/process-identity` and leaves an unconfirmable entry alone.

## Database

- better-sqlite3 is synchronous: every statement, and a chain of them, holds the event loop.
  - A request path never reads a whole run's payloads: it reads a kind through its index (`KIND_ROWS_ORDER`), a promoted column, or `RunKindRowsCache`. Ordered by `seq` alone SQLite walks every row of the run.
  - A read repeated for each call or conversation of a page is one statement, never one per call. A chain of reads, a large fold and a long map yield (`utils/event-loop-slices.ts`), never through a bare `setImmediate`: a request needs several turns, so one turn between slices keeps it waiting through several of them.
  - A fold that searches a run's rows per turn or per call is quadratic on a long thread: group or index the rows once.
  - A run row carries its team copies, hundreds of KB each: read only the fields needed, or `RunDao.rowsInOrder`.
- `BoundSqliteConnection` and `GeniroEntityManager` replace MikroORM's own driver and manager: never swap back. `insertMany` is for specs, in chunks.
- WAL is on: copying `geniro.db` needs `geniro.db-wal` too.
- A slow statement is logged by its shape only, never a value; keep the timing at the Kysely driver, since the ORM's own threshold never sees a Kysely query.

## Specs

- `src/__tests__/setup.ts` gives each file a fresh module registry, so a `vi.mock` reaches every module the file loads. What a file must put back, and time limits: root `AGENTS.md` → _Testing conventions_.
- A spec never bounds elapsed time, which a busy machine stretches. Order a wait with `src/__tests__/frozen-clock.ts` or a double that answers when the test says, and bound synchronous work by `src/__tests__/cpu-time.ts`. A hook that seeds, boots or stops a daemon uses `beforeAllDaemon` and its siblings, so no wait in it is unbounded.

## Whose runs these are

- A real profile's boot stamps every unstamped run as its own (user decision).
- Only runs stamped with this profile's id are reconciled, continued, held, woken, have their cards put back or are given a turn. A new path that starts or wakes a run asks this first.
- The command center writes into its manager chat only through `CommandCenterService.ownedManagerRunId` / `ownsManager`.
- A real profile never checks the folder: moving it keeps its runs.
- Known limit (user decision): the renderer reads a copied `running` run as working, so the refusal shows only after Stop.

## Diagnostics

- Debug lines go to the `debug` room, never a broadcast.

## Daemon endpoints

- Auth by prefix (`auth/token.guard.ts`): every route needs the launch token except the public prefixes `/health`, `/v1/artifacts` and `/v1/plugin-pages` (matched at segment boundaries) and two exact paths, `/v1/mcp/oauth/callback` and `/v1/slack/oauth/callback`, whose single-use `state` is the credential.
- `/v1/artifacts` and `/v1/plugin-pages` are gated by a 256-bit key of their own in the URL, per artifact and per page, because an iframe cannot send a header: compared in constant time, one uniform 404 for every failure, `Referrer-Policy: no-referrer`. Never put the launch token in a URL.
- `/ws` bypasses Nest guards, so every gateway authenticates through the one `enforceWsHandshakeAuth` (`auth/ws-auth.ts`).
- `/v1/mcp/<runId>/<nodeId>[/<conversationId>]` takes that node's own call token, revoked at run teardown, or the launch token. No other route accepts a call token.
- `/api/v1` (`v1/external-api/`) needs the launch token and `x-geniro-key`, which only this Geniro's own gate writes; it takes no work on trust from it but the key's id, name and right. What it answers is a promise to programs outside: a field or address may be added, never changed or dropped (`external-api.promise.spec.ts`). `lan-gateway.md` → _Programs with an access key_.
- `daemon.json` holds a second token beside the launch token. A route under `MainOnlyGuard` asks for it in `x-geniro-main`: Electron main reads it, and no window, device or server's page is ever given it. The keys of the user's machines are lent by it.
- `GENIRO_STAND=1` is stripped from every agent's env, and a packaged app never passes it to its daemon.

When adding or changing a route:

- Declare static segments before `:param` routes; the reserved team slugs are `RESERVED_TEAM_SLUGS`.
- Take query filters through a Zod DTO, never a bare `@Query`: an absent value lists everything. A list `scope` is an enum, never a boolean.
- Text that reaches a spawned CLI refuses control characters by field: instructions refuse C0 other than tab, LF and CR (`CustomInstructionsSchema`; a NUL in argv makes `spawn` throw). Member text and a stage's text refuse NUL only (`argvSafe`), because the same schema reads saved YAML. `configDir` is snapshotted onto the run, travels as env, never argv, and must exist; a CLI without the mechanism refuses it (`CONFIG_DIR_UNSUPPORTED`), never runs on the default account instead.
- A mid-turn message is told to the CLI first and written only once delivered, else `409 RUN_BUSY`.
- `PATCH /v1/tasks/:taskId` never accepts `runId`, `worktreePath` or `branch`.
- `GET …/file` and `GET …/image`: never widen the folders or drop the question for a paired device (`lan-gateway.md`).
- `/ws` counts are announced on transitions, and every path that ends one announces it. A non-terminal status write carries the hold that stands (`ChatService.setRunStatus`), or a waiting turn reads as working.
- Destructive routes: every `DELETE` on a chat, team, team run, project (its tasks too), task, label instruction, task view or share; `sweep-archived`; `shares/revoke-all`; `stats/team-versions/restore` (the file is backed up first). `shells/kill` and `processes/stop` signal processes, the latter explicit pids only, refusing the whole request when one is outside the run's detached set; the MCP config routes write the user's own CLI config.
