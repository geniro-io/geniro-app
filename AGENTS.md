# AGENTS.md

Guidance for AI coding agents (Claude Code, Codex, Cursor) working in this repository.

- Guidance lives only in `AGENTS.md` files (this one, `apps/daemon/AGENTS.md`, `apps/ui/AGENTS.md`, `apps/ui/src/main/AGENTS.md`) and the path-scoped rules in `.claude/rules/`.
- Beside each `AGENTS.md` stands a `CLAUDE.md` that is exactly one line, `@AGENTS.md`: Claude Code reads nested guides only through it. Never write guidance in a `CLAUDE.md`.
- Codex reads only the `AGENTS.md` files from the root down to its start directory, and no rule. Before changing a file, read every `AGENTS.md` between the root and it, and the rule of its area, which [`docs/code-map.md`](docs/code-map.md) names. `.codex/config.toml` raises its size limit only in a project the user trusted, so keep what an agent must not miss near the top.
- State each fact once, where the reader who needs it already is; elsewhere link to it.

**Contents**: [Issues and pull requests](#issues-and-pull-requests) · [Project overview](#project-overview) · [Commands](#commands) · [Coding conventions](#coding-conventions) · [Testing conventions](#testing-conventions) · [Constraints (local-first & security)](#constraints-local-first--security) · [Repository rules](#repository-rules) · [Architecture](#architecture)

---

## Issues and pull requests

The human version is [`CONTRIBUTING.md`](CONTRIBUTING.md).

**Filing an issue**

- Search first (`gh issue list -R geniro-io/geniro-app --state all --search "<words>"`); comment on a match instead of opening a duplicate.
- The forms in `.github/ISSUE_TEMPLATE/` are web-only. From `gh` or the API, write one `###` heading per field `label` of `bug_report.yml` or `feature_request.yml`, in order, and pass `--label bug` or `--label enhancement`. Write "unknown" rather than guessing a version.
- A request that needs a cloud service, telemetry or an account is out of scope (see _Constraints_).
- Never paste a debug log you have not read: it can hold paths and, with `agent-stdio` on, the user's conversation.

**Opening a pull request**

1. Work on a branch and open the pull request against `develop`, the default branch. Never push to `develop` or `main`, even where an admin bypass would allow it. Without push access: `gh repo fork geniro-io/geniro-app --clone`, push to the fork, `gh pr create -R geniro-io/geniro-app`.
2. The PR title is the release: PRs into `develop` are squash-merged so semantic-release reads the title. Use `type(scope): subject` (`fix(ui): …`, `feat(daemon): …`), for commit messages too. Only the maintainer merges into `main` (see _Releases_).
3. The body follows `.github/pull_request_template.md`, every heading in its order. `gh pr create --body` replaces the template, so write the headings yourself; "nothing" where a section is empty, name the agent under _AI assistance_, tick only what was actually done.
   - A `fix: …` or `fix(…): …` PR also adds, under _Why_, one visible line per defect or request it covers: `Defect source: <#PR that introduced it | older code | new request | stand> · severity: high | medium | low · found by: <user | review | QA | CI | author> · known before that merge: yes | no`
   - Give the source PR's number whenever git history can find it; "older code" only when it cannot. "new request": not a defect, the ask changed. "stand": a defect of the local stand or test tooling, not of the product. Severity "high": a main flow is broken, data is lost or access is exposed; "medium": people meet it in normal use but can work around it; "low": anything less. "found by": who noticed it first. "known before that merge": whether the defect was already known when the named PR merged; "no" when none is named.
   - Counting: take the PRs merged in a window that starts after #1307 merged (before it a missing line means unknown, not zero) and ended at least 14 days ago. The figure is the share of them that a fix PR merged within the next 14 days names as source with severity high or medium; each source PR counts once, however many fixes name it. Report fix PRs without the line separately, as unknown. Read the lines from merged PR bodies, from the window's start to 14 days past its end: `gh pr list -R geniro-io/geniro-app --state merged --search "merged:YYYY-MM-DD..YYYY-MM-DD" --limit 1000 --json number,title,mergedAt,body`. At 1000 results the list is cut: split the date range and merge the parts by PR number.
4. Before pushing, `pnpm full-check` passes. A changed daemon route or wire schema also needs `pnpm generate:api` with the regenerated client committed.
5. A change a user sees also updates that feature's page under `docs/features/` (a new page is listed in `docs/features/README.md`), with any figure or screenshot it cites. `README.md` changes only with one of its six headline features, the install steps or the agents table. A removed feature leaves its page, and the README if it was a headline. For the same change, ask the person you work for whether geniro.io should show it too; the site lives in its own repository, so never change it from here.
6. Every PR adds one changelog fragment, `changelog/unreleased/<short-slug>.md` (`.claude/rules/changelog.md`). Never edit `CHANGELOG.md`, write a version or write a release note in a feature PR.
7. Open it with `--draft` while unfinished.

**Never, in a contribution**

- Commit a credential, token or `.env` file.
- Hand-edit `apps/ui/src/renderer/autogenerated/` (regenerate it).
- Add a cloud service, telemetry or an account.
- Reformat or restructure code the change does not need, especially vendored `packages/*` files.
- Delete a persisted settings key without migrating what it holds (`.claude/rules/ui-settings.md` → _Data-loss rules_).

CI is `ubuntu-22.04`, headless, so a Linux sandbox can run all of `pnpm full-check`. `pnpm generate:api` also needs a JVM. Driving the real UI on headless Linux is the `run-desktop` skill (`.claude/skills/run-desktop/`); on a Mac use `pnpm dev` or a stand.

---

## Project overview

geniro-app is a local-first macOS desktop app for composing and running teams of CLI coding agents. Everything runs on the user's machine; there is no cloud.

- An Electron UI (`apps/ui`) supervises a bundled NestJS daemon (`apps/daemon`) that listens on loopback only.
- The daemon is built on packages vendored from the sibling Geniro monorepo, adapted for local use (`.claude/rules/vendored-packages.md`).
- Agents are driven headlessly through their CLIs only: `claude -p`, `cursor-agent acp` (ACP), `grok agent --no-leader stdio` (ACP) and `codex app-server` (its own JSON-RPC). No SDKs, no LangGraph, no Python.
- Every fact about one CLI lives in its own adapter: `v1/agents/adapters/<cli>/` in the daemon, `main/agents/<cli>.ts` in Electron main. The renderer reads per-agent facts from `GET /v1/capabilities` and never spells an agent's name.

Stack: TypeScript 6, Node 24.15+, NestJS 12 (Fastify), MikroORM + better-sqlite3, React 19 + Tailwind v4 (electron-vite), pnpm 11 + Turbo, swc, Vitest, ESLint + oxlint + Prettier.

---

## Commands

Run from the repo root. pnpm only.

### Daily development

```bash
pnpm install            # install workspace deps
pnpm rebuild:native     # make better-sqlite3 load under Electron's Node, or fail
pnpm dev                # launch the Electron app; it spawns and supervises the daemon
pnpm daemon:dev         # daemon-only watch loop from TS source under Electron-node
pnpm storybook          # component catalog (dev only, never packaged)
```

- Run `pnpm rebuild:native` after every `pnpm install` and after any Electron or Node version change: the daemon and several test suites run under Electron's Node. It opens a database there and exits non-zero with the load error when that fails. An empty `build/Release/` is normal (better-sqlite3 ships a prebuild).
- Beside an installed Geniro, run `GENIRO_UI_USER_DATA=<dir> pnpm dev`; otherwise dev shares the real profile's single-instance lock and quits silently.
- Never move `pnpm daemon:dev` to `tsx`/esbuild: esbuild emits no decorator metadata, so Nest DI breaks.
- Never add `--watch-kill-signal=SIGKILL`: the default SIGTERM lets Nest shutdown hooks remove the pidfile and reap spawned agents.

### Build, types, lint

```bash
pnpm build              # turbo: swc → dist/ (packages, daemon); electron-vite → out/ (UI)
pnpm check-types        # tsc --noEmit per workspace; the only type-check, swc does none
pnpm lint               # oxlint, then eslint; no fixes
pnpm lint:fix           # oxlint auto-fix, eslint + prettier auto-fix, then oxlint again to check
```

- One root `.swcrc` emits CommonJS with decorator metadata; entities and Nest DI depend on it. `@packages/*` resolve to TypeScript source through the root tsconfig paths.
- Two linters, no rule in both. oxlint (`.oxlintrc.json`) runs the rules that need types on TypeScript's Go port, without a Node heap; ESLint (`eslint.config.mjs`) runs everything else and Prettier, and never builds a program. A new type-aware rule goes to `.oxlintrc.json`: in ESLint it fails for want of type information, and turning `projectService` back on costs about 4 GB on the daemon.
- Silence an oxlint rule with `// oxlint-disable-next-line typescript/<rule> -- <why>` and an ESLint rule with `eslint-disable-next-line`; each linter ignores the other's comments and warns about its own unused ones.
- `oxlint` runs with `--no-ignore=vcs`: by default it skips what `.gitignore` names, and ESLint does not.
- `oxlint` and `oxlint-tsgolint` are exact pins, moved together; `oxlint`'s peer range names the oldest `oxlint-tsgolint` it takes.

### Testing

Always use the package scripts, never `vitest` directly.

```bash
pnpm test:unit                                   # all unit tests
pnpm --filter @geniro/daemon test:unit           # one workspace
pnpm --filter @geniro/ui test:unit src/shared/themes.spec.ts   # one spec, path relative to the workspace
pnpm test:scripts                                # scripts/ and scripts/stand/
pnpm test:cov                                    # coverage, vendored packages only
```

- `apps/ui/turbo.json` drops `^build` from the UI's tasks, so a daemon or package edit replays them from turbo's cache. That is sound only while the UI imports no workspace package, which eslint enforces; a change that needs such an import restores `^build` there and lifts the rule.
- Every file outside a workspace's `src/` that one of its tasks reads, the oxlint, ESLint, Prettier and Vitest configs included, must be listed in that task's `inputs` (root, `apps/ui` and `apps/daemon` `turbo.json`), or a stale cached result passes. `scripts/__tests__/turbo-inputs.test.mjs` fails on a relative path it finds unlisted.

### A local stand (macOS)

A worktree's own Electron app and daemon on a scratch profile, beside the installed Geniro:

```bash
node scripts/stand/boot.mjs <worktree> [--seed <scenarios>] [--fresh] …   # prints one JSON line with its launchId
node scripts/stand/cdp.mjs <launch id> eval|shot|click|align|reach|…
node scripts/stand/phone.mjs start --launch <stand launch id>              # the paired phone
node scripts/stand/stop.mjs <worktree> [--launch <id>] [--dry-run]
```

- Read [`scripts/stand/README.md`](scripts/stand/README.md) before the first one: every option, the seed scenarios, and re-shooting the README and brand images.
- Drive a stand only by its launch id. A port is never proof: stands of other sessions take the same slots.
- A dev or `--built` boot rebuilds what the stand runs: the daemon, and the app with `--built`. `--no-build` serves what is already built. `--app` does not rebuild the daemon inside the given bundle.
- A stand starts no real agent unless booted with `--real-agents`, which spends the user's own account.
- A Linux server of the user's, for Settings → Machines, is played by a container: `node scripts/remote-stand/remote-stand.mjs up <name>` ([`scripts/remote-stand/README.md`](scripts/remote-stand/README.md)). The Docker machine under it is shared: never start, stop or configure it.
- Never start Chrome, Chromium or Chrome for Testing by hand, or from a script, without `--use-mock-keychain --password-store=basic`: macOS then asks the user for their login Keychain. `phone.mjs`, Playwright and `agent-browser` pass them.

### Before finishing any work

```bash
pnpm full-check         # must pass
```

- It chains `sync:agent-rules --check` → build → check-types → build:tests → lint → test:unit → test:integration (`build:tests`, `test:integration` and `test:e2e*` are placeholders). It runs `lint` without fixing, as CI does: on a failure run `pnpm lint:fix` and commit what it changed. CI also runs `pnpm build-storybook`, the only gate that compiles story files.
- To time its steps, or run them on a cold cache: `scripts/perf/README.md`.
- `turbo.json` sets `agentGuidance: false`. If turbo ever injects a managed block into `AGENTS.md`, delete it by hand.
- A guard, cleanup or fix added on one path: check every sibling path that reaches the same operation, failure branches included.
- "Verified" means seen working in the app the user runs; name evidence from a stand, a harness or a spec as exactly that. Never kill the user's daemon to get there while `isBusy` is true or errors: a killed turn cannot be recovered.

### Packaging, changelog and releases

```bash
pnpm --filter @geniro/ui build:mac       # DMG + zip into release/dist/
pnpm changelog:check    # parse CHANGELOG.md, every changelog/unreleased/ fragment and every release note
pnpm changelog:changes  # every change no stable release carries yet, by kind, with its PR
```

- `build:mac` signs with the certificate named by `GENIRO_SIGN_IDENTITY`; without it the build is ad hoc and never a release (`.claude/rules/packaging-config.md`).
- Two channels. Every merge into `develop` publishes a beta, `vX.Y.Z-beta.N` (the newest five are kept); a stable `vX.Y.Z` is cut only when the maintainer merges the release PR `develop` → `main` with a merge commit and a new release note.
- After every stable, the workflow opens `back-merge/vX.Y.Z` → `develop`; the maintainer merges it with a merge commit, and no beta is cut until then.
- An urgent fix goes on `hotfix/<slug>` from `main`, into `main` by PR with a merge commit, a fragment and a short note, and is merged back like any release.
- Maintainer only, never unasked: `pnpm changelog:fold` (its own PR), `pnpm up-versions` (cuts a release tag), a release note.
- Workflow logic lives in `scripts/release/`; the rules are in `.claude/rules/changelog.md` → _Release notes_.

### Regenerating the renderer's daemon client

```bash
pnpm generate:api       # daemon OpenAPI → apps/ui/src/renderer/autogenerated/ (committed)
```

- Run after changing any daemon route or wire schema, and commit the diff.
- Needs the daemon built (`pnpm build`) and a JVM. It boots a throwaway daemon on a temp userData dir and never reads a running one; `GENIRO_SWAGGER_URL` points it at a live one explicitly.

### Dependency upgrades & commits

```bash
pnpm run upgrade        # bump workspace deps (ncu, peer-aware) + reinstall
pnpm commit             # conventional commit via commitizen
```

- Use `pnpm run upgrade`, never bare `pnpm upgrade` (that is pnpm's own `update`). It holds back `typescript`, `electron`, `zod` and `nestjs-zod` (`scripts/upgrade.sh` says why). The `fastify` / `socket.io` pins under `overrides` in `pnpm-workspace.yaml` match what the Nest platform packages pin; never move them in an upgrade.
- After an upgrade: `pnpm generate:api` must produce an empty diff, `apps/daemon/src/main.boot.spec.ts` must pass, and drive a real chat turn in the app. After an Electron upgrade also run the plugin page's network probe on a stand (the network-constraints rule, item 11).
- `patches/` removes the `process.title` line of Vitest's watchdog: under Electron-as-node on macOS it puts an "exec" icon in the Dock on every test run. pnpm refuses the install once the patched version is gone; re-check the new `dist/workers/watchdog.js` before moving or dropping the patch.
- The husky `commit-msg` hook rejects a message that is not conventional. The `pre-commit` hook refuses a staged `.ts`/`.tsx` that git would treat as binary: write a control character as an escape (`\u0000`). Never `--no-verify`.

### Database schema

- The daemon syncs the SQLite schema additively at launch (`orm.schema.update({ safe: true })`). A new column or table needs nothing more.
- What the sync cannot express (a rename, a data or YAML rewrite) is a step in the daemon's journaled runner (`apps/daemon/AGENTS.md` → _Migrations_), run BEFORE the sync. Never MikroORM's Migrator, never a raw-SQL migration.
- A `settings.json` key rename or reshape is a step in `apps/ui/src/main/settings-migrations.ts`, applied to the raw file before `readSettings` (`settingsVersion`).

---

## Coding conventions

- Comments: almost never. Names and code carry the meaning. Never write a comment that restates the code, narrates history ("was", "used to", "reported as"), or quotes a user's request or feedback, in any language. The rare exception is one short line on a constraint the code cannot show.
- No `any`: use specific types, generics, or `unknown` with type guards.
- Throw the custom exceptions from `@packages/common` (`NotFoundException`, `BadRequestException`, …). Never swallow errors silently.
- Import shared packages as `@packages/*`.
- Statistics of a run, thread, call conversation, agent or sub-agent are counted by the daemon over every row of the run, never folded from the renderer's loaded window or bounded by a listing cap (`.claude/rules/daemon-stats.md` → _Whole-history figures_).
- "Team" is the thing, in code, wire, storage and copy (`Team`, `TeamsApi`, `TeamStoreService`, the daemon's `v1/teams/`). A saved agent is a file of its own; a team is members (each a saved agent, by `uses`, with a public `role`, private `instructions` and an optional `character`), one first-message trigger naming a member, instruction blocks addressed to an audience, and optional stages with responsible members; nothing is wired — any member may call any other. An agent or a team may be based on another and hold only what differs (`.claude/rules/agents-library.md`). New code says "member" for an agent's place in a team, "saved agent" for the agent. "Graph" and "node" survive for teams written before that (the legacy reader, `teamFromWorkflow`), the stage graph, the stored payload keys `nodeId` / `callerNodeId` / `calleeNodeId`, and the run-state code over the `node_state` table. "Workflow" stays only where it is someone else's word: Claude Code's own dynamic workflows, GitHub Actions, and the readers of rows stored before the rename.

---

## Testing conventions

- Vitest, transformed by swc (`vitest.base.ts`); tests run from source.
- `@geniro/daemon`, `@packages/mikroorm` and `@geniro/ui` run their suites under Electron's Node (`ELECTRON_RUN_AS_NODE`), the runtime the code ships on — the UI suite for its Node APIs; run `pnpm rebuild:native` first (_Daily development_).
- Unit tests are co-located `*.spec.{ts,tsx}`. Run them through the package scripts, never `vitest` directly.
- Every run has a temp directory of its own, removed when it ends (`vitest.tmpdir.ts`), so what a spec leaves in `tmpdir()` never reaches the system one.
- Specs are type-checked: `check-types` uses `tsconfig.json`, which includes specs and `__tests__/`. Never narrow it to the spec-excluding `tsconfig.build.json`.
- React component tests put `// @vitest-environment jsdom` on line 1. Wrap module-scope spies used in a `vi.mock` factory in `vi.hoisted(() => ({ … }))`.
- Never skip on a missing env or service; a missing prerequisite fails loudly.
- No flaky tests: fix nondeterminism at the source, never retry around it. Surface any pre-existing failure you meet and propose a fix.
- Time is their usual source, since the machine may be starved. In the daemon and UI suites a test's default limit counts its worker's own heartbeats, not the clock (`vitest.test-limit.ts`): 5 s on a free machine, longer on a busy one. `vi.waitFor` and `expect.poll` last as long as the test, not Vitest's one second. So a wait names no `timeout`, a hand-written one reads no clock, and a test names a limit only when it takes longer than 5 s on a free machine. A spec that reads the real process table drops the daemon's own deadline on it (`apps/daemon/src/__tests__/patient-ps.ts`).
- The files of those two suites share worker processes (`isolate: false`). A file puts back what it changes in the process (fake timers, `process.env`, the cwd), and mocks a built-in (`node:fs`, …) with a factory spreading `importOriginal`, never `{ spy: true }`, which patches the shared module itself. `vitest.process-state.ts` fails the file that leaves any of it behind, and puts it back before the next one. What each file starts on: the _Specs_ section of its app's guide.
- **Before you write, change or delete a test, read `.claude/rules/testing.md`**: which tests are worth having, which to leave out, when one may be deleted, and no false pins. It loads by itself only once a spec file is open, so read it before you plan one.

---

## Constraints (local-first & security)

**No cloud service of geniro's own and no remote code paths.** No geniro backend, telemetry, account or sync. geniro never holds a credential of its own, syncs user data anywhere, or talks to a machine on someone else's say-so. Exactly thirteen kinds of outbound call are allowed — the user's own login for the user's own data; geniro's own public release metadata and artifacts; an artifact page loading public libraries; the public model price catalog; a CLI vendor's installer on the user's press or on a server they added; an encrypted artifact page sent through the user's own CLI; a gallery picture or a card's media an agent named by URL; the in-app browser; a plugin command the user approved; an MCP server the user added to Geniro; a plugin's page, to the sites its approved `plugin.yaml` names; the user's own Slack app; the user's own machine over the user's own SSH — and the LAN gateway, with its public tunnel, is the one inbound exception. The limits of each are in `.claude/rules/network-constraints.md`; read it before adding or changing anything that reaches the network.

**Other hard rules**

- No Python runtime; the whole stack is TypeScript.
- Secrets live in the macOS Keychain only, never SQLite or a file; on a Linux server, which has none, in one 0600 file (`.claude/rules/storage-split.md`). The app stores five kinds — a share key (service `geniro.share`), one item per MCP registry server (service `geniro.mcp`), the tokens of the user's Slack app, with a company app's key while it is needed (service `geniro.slack`), one SSH key per server of the user's (service `geniro.machine`) and the sign-ins for those servers (service `geniro.login`), and the `geniro` command a sixth, its login (service `geniro.cli`) — each written through `/usr/bin/security -i` on stdin (`agents/utils/keychain-store.ts`) so it never rides argv. Two accepted exceptions: an agent's own share link in its transcript, and the in-app browser's cookie jars (both in `.claude/rules/storage-split.md`). The loopback token in `daemon.json` is not a user secret.
- Child env: `buildChildEnv` (`utils/child-env.ts`) strips every `GENIRO_`-prefixed key, the daemon's own `ELECTRON_RUN_AS_NODE` and every adapter's `auth.isolatedEnvKeys`, then each adapter re-injects only its own `auth.inheritedEnvKeys`. Never un-strip a name: an inherited user credential must not reach another CLI's child. It gives a child without a locale one (`utils/child-locale.ts`), and adds the kill guard last (`utils/child-kill-guard.ts`; what a child's shell then refuses to kill: `.claude/rules/daemon-run-processes.md` → _Kill guard_).
- Every child process the daemon spawns registers with `ProcessRegistry`, and every detached group is recorded in the child journal; never spawn an unmanaged child. The resident owners (`AgentSessionRegistry`, `EmbeddingProcessService`, `SpeechProcessService`, `McpServerProcesses`) stay out of the registry, never out of the journal, and close what they own on shutdown. The reaper never kills on a pid alone: it re-confirms identity through `utils/process-identity` and leaves an unconfirmable entry alone.
- Run-scoped kills (archive, delete, the sweeps) follow `.claude/rules/daemon-run-processes.md`; never widen them.
- Agent and team definitions are YAML; SQLite holds runtime and history only. Where every kind of data lives and what outlives a run's teardown: `.claude/rules/storage-split.md`.
- Persist, then emit: a streamed, replayable row gets its monotonic `seq` and is written before it is published.
- The daemon binds `127.0.0.1` only and gates every non-public route with the per-launch token.
- No tmux or PTY scraping for graph execution. Inspection is a handoff to the user's own terminal (`v1/handoff/`).

---

## Repository rules

The rules under `.claude/rules/` are part of this file's contract. Each loads by itself when a file under its `paths:` is touched: in Claude Code from the rule, in Cursor from its generated copy `.cursor/rules/<name>.mdc`. On Codex, and on Cursor when the rule is not in context, open the rule for the area before editing it: [`docs/code-map.md`](docs/code-map.md) names it.

- A rule's frontmatter holds only a one-line `description:` and a `paths:` block list, one quoted pattern a line with no brace group or comma. Name only the paths whose editor needs the rule.
- After adding, renaming or editing a rule, run `pnpm sync:agent-rules` and commit what it writes; never edit a generated file. A new rule also gets its place in the code map.
- A rule states what must stay true and why when the reason is not obvious. It does not describe what the code or the screen already shows.

---

## Architecture

`docs/code-map.md` maps a task to its entry points, its rule and the layers it crosses.

- **The daemon** (`apps/daemon`): `apps/daemon/AGENTS.md`. It writes the pidfile (`daemon.json`: pid, host, port, per-launch token, version, entry, startedAt) only after the schema sync and a healthy listen, then prints `GENIRO_DAEMON_READY {port}`; the UI reads host and port from it and never assumes them. Which few paths are public, and why the launch token never goes into a URL: `apps/daemon/AGENTS.md` → _Daemon endpoints_.
- **The UI** (`apps/ui`): `apps/ui/AGENTS.md` (the renderer) and `apps/ui/src/main/AGENTS.md` (Electron main: IPC, git and worktrees, daemon supervision, terminal, LAN gateway, app updates, security).
- **The daemon API client is generated, never hand-mirrored.** `pnpm generate:api` emits every wire type and one API class per swagger tag into `apps/ui/src/renderer/autogenerated/`; the renderer never restates a daemon HTTP shape. `renderer/daemon-api.ts` is the only hand-written transport, and `createDaemonApis(handle)` binds every API class, one object per daemon launch that every screen shares. The daemon's side: `.claude/rules/daemon-module-structure.md`.
- **Design system**: `.claude/rules/renderer-design-system.md` and `.claude/rules/renderer-components.md`. The redesign in progress is built to `docs/redesign/` (its `README.md` says how); an implementation never differs from its reference unnamed.
- **Agent instructions**: geniro's preamble contradicts the CLI's own claim that output goes to a terminal, and says when each of geniro's tools is the move. Every claim in it must match this renderer; never promise remote images or image output blocks, and say nothing about response length (`.claude/rules/daemon-agent-instructions.md`).