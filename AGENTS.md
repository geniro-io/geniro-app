# AGENTS.md

Guidance for AI coding agents (Claude Code, Codex, Cursor) working in this repository.

- Guidance lives only in `AGENTS.md` files — this one, `apps/daemon/AGENTS.md`, `apps/ui/AGENTS.md` and `apps/ui/src/main/AGENTS.md` — and the rules under `.claude/rules/`. `.geniro/instructions/` holds the Geniro plugin's own run rules (Claude Code only).
- Each of those directories also has a `CLAUDE.md` that is exactly one line, `@AGENTS.md`. Never write guidance in a `CLAUDE.md`; a guide added in a new directory gets both files.
- Why both: Codex reads only `AGENTS.md` (root down to its start directory); Cursor reads `AGENTS.md` at every level; Claude Code receives a nested guide whole only through the `CLAUDE.md` import.
- Codex cuts the chain at `project_doc_max_bytes`. `.codex/config.toml` raises it to 128 KiB, but Codex reads that file only in a project the user trusted (untrusted: 32 KiB), so keep the rules an agent must not miss near the top of this file.
- Codex reaches the rules and the nested guides as skills: `.agents/skills/rule-<name>/` and `.agents/skills/guide-<dir>/`, generated (see below).

**Contents**: [Issues and pull requests](#issues-and-pull-requests) · [Project Overview](#project-overview) · [Commands](#commands) · [Coding conventions](#coding-conventions) · [Testing conventions](#testing-conventions) · [Constraints (local-first & security)](#constraints-local-first--security) · [Repository rules](#repository-rules) · [Architecture](#architecture) · [A note on vendored packages](#a-note-on-vendored-packages)

---

## Issues and pull requests

Agents may file issues and open pull requests. The human version is [`CONTRIBUTING.md`](CONTRIBUTING.md).

**Filing an issue**

- Search first (`gh issue list -R geniro-io/geniro-app --state all --search "<words>"`); comment on a match instead of opening a duplicate.
- The forms in `.github/ISSUE_TEMPLATE/` are web-only. From `gh issue create` or the API, write the body with the same `###` headings the form produces, and pass `--label bug` or `--label enhancement`.
- Bug: `### Geniro version`, `### macOS version and chip`, `### Which agent was involved?` (claude / cursor-agent / grok / codex / a team / none), `### Agent CLI version`, `### Steps to reproduce`, `### What happened, and what did you expect?`, `### Debug log`, `### Anything else?`. Write "unknown" rather than guessing a version.
- Feature: `### What problem are you trying to solve?`, `### What would you like to happen?`, `### What do you do today instead?`, `### Would you like to work on it?`. A request that needs a cloud service, telemetry or an account is out of scope (see _Constraints_).
- Never paste a debug log you have not read: it can hold paths and, with `agent-stdio` on, the user's conversation.

**Opening a pull request**

1. Work on a branch and open the pull request against `develop`, the default branch; never push to `develop` or `main` (their rulesets require a pull request passing `CI Pass`, but admins can bypass them, so never push directly anyway). Without push access: `gh repo fork geniro-io/geniro-app --clone`, push to the fork, `gh pr create -R geniro-io/geniro-app`.
2. The PR title is the release: squash-merge PRs into `develop` so semantic-release reads the title (a merge commit makes it read the branch's own commit messages instead), so use `type(scope): subject` (`fix(ui): …`, `feat(daemon): …`). Commit messages use the same format. Only the maintainer merges into `main`, always with a merge commit: the release PR `develop` → `main`, and a hotfix PR (see _Releases_ below).
3. Every PR body follows `.github/pull_request_template.md`. `gh pr create --body` replaces the template, so write its headings yourself, in order: `## Why` (with `Closes #N` when there is an issue), `## What changed`, `## How it was verified`, `## Not in this PR` ("nothing" when empty), `## AI assistance` (name the agent), `## Checklist` (tick only what was actually done).
4. Before pushing, `pnpm full-check` passes; it runs `lint` as CI does, without fixing. When lint reports a problem, run `pnpm lint:fix` and commit what it changed. A changed daemon route or wire schema also needs `pnpm generate:api` with the regenerated client committed.
5. A change that adds a user-facing feature or changes how one behaves also updates that feature's page under `docs/features/` (or adds a page and lists it in `docs/features/README.md`), with any figure or screenshot it cites. `README.md` changes only when one of its six headline features, the install steps or the agents table change. A removed feature leaves its page, and the README too if it was a headline. Internal refactors, fixes that change nothing a user sees, and docs-only changes need no feature-page edit. For the same change, ask the person you work for whether geniro.io should show it too; the site lives in its own repository, so never change it from a pull request here.
6. Every PR adds one changelog fragment, `changelog/unreleased/<short-slug>.md`: what changed, in a user's words, under `### New` (each with a short description under it), `### Improved`, `### Fixed` or `### Internal` (nothing user-visible). Never edit `CHANGELOG.md` or write a version in a feature PR; the release that carries the fragment is read from git at build time. Before a stable release the maintainer has the release note drafted (`changelog/releases/<YYYY-MM-DD>/notes.md`); a feature PR never writes one. Format and rules: `.claude/rules/changelog.md`.
7. Open it with `--draft` while unfinished.

The issue-heading and PR-heading lists above are twins of the forms and the template: change one, change the other in the same commit.

**Never, in a contribution**

- Commit a credential, token or `.env` file.
- Hand-edit `apps/ui/src/renderer/autogenerated/` (regenerate it).
- Add a cloud service, telemetry or an account.
- Reformat or restructure code the change does not need, especially vendored `packages/*` files.
- Delete a persisted settings key without migrating what it holds (see `.claude/rules/storage-split.md` → Settings).

**Where checks run**: CI is `ubuntu-22.04`, headless, so a Linux sandbox can run all of `pnpm full-check`. `pnpm generate:api` also needs a JVM. Driving the real UI on headless Linux is the `run-desktop` skill (`.claude/skills/run-desktop/`); on a Mac use `pnpm dev`.

---

## Project Overview

geniro-app is a local-first macOS desktop app for composing and running teams of CLI coding agents. Everything runs on the user's machine; there is no cloud.

- An Electron UI (`apps/ui`) supervises a bundled NestJS daemon (`apps/daemon`) that listens on loopback only.
- The daemon is built on packages vendored from the sibling Geniro monorepo, adapted for local use (SQLite, no Sentry/Redis/cloud).
- Agents are driven headlessly through their CLIs only: `claude -p`, `cursor-agent acp` (ACP), `grok agent --no-leader stdio` (ACP) and `codex app-server` (its own JSON-RPC). No SDKs, no LangGraph, no Python.
- Every fact about one CLI lives in its own adapter: `v1/agents/adapters/<cli>/` in the daemon, `main/agents/<cli>.ts` in Electron main. The renderer reads per-agent facts from `GET /v1/capabilities` and never spells an agent's name.
- Scope and milestones live in `.geniro/planning/geniro-app-v1/` (local, gitignored).

Stack: TypeScript 6, Node 24.15+, NestJS 12 (Fastify), MikroORM + better-sqlite3, React 19 + Tailwind v4 (electron-vite), pnpm 11 + Turbo, swc, Vitest, ESLint + oxlint + Prettier.

---

## Commands

Run from the repo root. pnpm only. Run `pnpm install` first.

### Daily development

```bash
pnpm install            # install workspace deps
pnpm rebuild:native     # make better-sqlite3 load under Electron's Node, or fail
pnpm dev                # launch the Electron app; it spawns and supervises the daemon
pnpm daemon:dev         # daemon-only watch loop from TS source under Electron-node
pnpm storybook          # component catalog (dev only, never packaged)
```

- Run `pnpm rebuild:native` after every `pnpm install` and after any Electron or Node version change. The daemon and the `@packages/mikroorm` tests run under Electron's Node (`ELECTRON_RUN_AS_NODE`), so `better-sqlite3` must load there. better-sqlite3 13 is N-API and loads its bundled `prebuilds/<platform>-<arch>.node` ahead of `build/Release/`, so electron-rebuild compiles nothing while that prebuild exists and an empty `build/Release/` is normal. The command then opens a database under Electron (`scripts/check-native.mjs`), prints the binary it loaded, and exits non-zero with the load error when it does not load.
- Beside an installed Geniro, run `GENIRO_UI_USER_DATA=<dir> pnpm dev`; otherwise dev shares the real profile's single-instance lock and quits silently.
- Never move `pnpm daemon:dev` to `tsx`/esbuild: esbuild emits no decorator metadata, so Nest DI breaks.
- Never add `--watch-kill-signal=SIGKILL`: the default SIGTERM lets Nest shutdown hooks remove the pidfile and reap spawned agents.

### Build, types, lint

```bash
pnpm build              # turbo: swc → dist/ (packages, daemon); electron-vite → out/ (UI)
                        # swc emits CommonJS with decorator metadata (`legacyDecorator` + `decoratorMetadata`) from one root `.swcrc`; entities and Nest DI depend on it
pnpm check-types        # tsc --noEmit per workspace (swc does not type-check)
                        # `@packages/*` resolve to TypeScript source via the root tsconfig paths, so packages ship no `.d.ts`; this is the only type-check
pnpm lint               # oxlint, then eslint; no fixes
pnpm lint:fix           # oxlint auto-fix, eslint + prettier auto-fix, then oxlint again to check
```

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
pnpm test:cov                                    # coverage, vendored packages only (common, http-server, metrics); the apps define no `test:cov`
```

- `apps/ui/turbo.json` drops `^build` from the UI's `build`, `check-types`, `lint` and test tasks, so a daemon or package edit replays them from turbo's cache. That is sound only while the UI imports no workspace package (`@geniro/daemon`, `@packages/*`), which an eslint `no-restricted-imports` rule enforces; a change that needs an import restores `^build` there and lifts the rule.
- A cached task is only as honest as its `inputs`: every file outside a workspace's `src/` that one of its tasks reads must be listed there. The root `turbo.json` lists the eslint, oxlint, prettier and vitest files, `apps/ui/turbo.json` the daemon sources the UI specs read, `apps/daemon/turbo.json` the `site/` and UI files the daemon specs read. A spec that reads a new file outside its workspace adds it to those `inputs`; `scripts/__tests__/turbo-inputs.test.mjs` fails on a relative path it finds unlisted.

### Seeding a throwaway profile

```bash
GENIRO_USER_DATA="$HOME/Library/Application Support/Geniro-dev" \
  pnpm --filter @geniro/daemon seed
```

Seed rules: `apps/daemon/AGENTS.md`. `GENIRO_SEED_SCENARIOS=waiting-question,working-threads,long-transcript,waterfall-figures` (or `all`) adds those states to the default fixtures; `rich-thread` is one thread with every transcript element, for judging the chat design in one scroll; `relay-thread` is a run whose history holds a hand-off row, with the three run-level turn ends; `inbox-cards` is the Inbox's four states (a decision with a plan and an acceptance page, a finish with no action, a question and a failure); `crowded-threads` is fourteen threads waiting on the user, each on a card of one project, for the command center's long threads list; `pool-big-figures` is one team thread whose Team activity rows sit on pool seats of three (Claude and Codex, and a Claude member whose seats name no model) with the widest figures a phone row carries, the owner's call among them (seat 3, 436.1k / 1M, $41.57, 13h 49m 13s), for the call row at 360 px; `agent-authored` is a knowledge document and a pending change from agents, a proposed document, two past system analyses and a member judged by another CLI, for every place that names the agent behind it; `team-analysis-runs` is a library team with 140 finished runs for an analysis's run limit and count line; `all` leaves it out, since it crowds the chat list. `readme` alone is the world the README's, the `docs/features/` pages' and the LinkedIn images' screenshots are shot from (`docs/screenshots/`, `docs/brand/linkedin/shots/`), with no default fixtures beside it; `all` leaves it out.

### Brand images and README screenshots

```bash
node scripts/stand/boot.mjs <worktree> --seed readme      # a stand on the README world
node scripts/brand/shoot.mjs <launch id>                   # re-shoot docs/screenshots and docs/brand/linkedin/shots
node scripts/brand/render.mjs                             # slides, carousel PDF and covers into docs/brand/linkedin/out
```

- The templates live in `docs/brand/linkedin/`: one `slide.html` drawn once per entry of `slides.json` (the ten slides and the covers), with the shared `brand.css`. A new slide is a new `slides.json` entry.

### A local stand (macOS)

A worktree's own Electron app and daemon on a scratch profile, beside the installed Geniro. One command per action, from any directory:

```bash
node scripts/stand/boot.mjs <worktree> [--slot k] [--seed <scenarios>] [--fresh] [--headed] [--no-stand-mode] [--real-agents] [--built|--app <Geniro.app>] [--remote-access]   # prints one JSON line: launchId, pids, ports, profile, standMode, realAgents, log, headless
node scripts/stand/cdp.mjs <launch id> eval|shot|click|text-click|align|reach|reload|raw|width|cpu|type|preload|tab …
node scripts/stand/stop.mjs <worktree> [--launch <id>] [--dry-run]                   # explicit PIDs from the printed list only
node scripts/stand/phone.mjs start --launch <stand launch id> [--width 390|360]       # the paired phone: a headless Chrome for Testing on that stand's gateway, prints one JSON line: launchId, pid, cdp port, profile
node scripts/stand/phone.mjs stop <pid> [--dry-run]                                 # only a phone this helper recorded, checked by pid, start time, profile and port
```

- Every start has a launch id (`stand-…` from `boot.mjs`, `phone-…` from `phone.mjs`), recorded under `$TMPDIR/geniro-stands/launches/<id>.json` (`scripts/stand/launch.mjs`) with the pid, start time (`ps`'s `lstart`) and browser id (`/json/version`) of the process on its CDP port, its worktree, profile and ports. `boot.mjs` hands the app its id in `GENIRO_STAND_LAUNCH`, which the app reports as `getStatus().standLaunch` only beside a `GENIRO_UI_USER_DATA` of its own (`apps/ui/src/main/stand-launch.ts`), and fails the boot unless the renderer names it. `cdp.mjs` and `shoot.mjs` take only a launch id, never a port: before every command, each one of a `then` chain too, the record must say `up`, the CDP port's one listener must be the recorded pid with the recorded start time and browser id, and the page must prove it (the app's renderer names the launch; a phone's page is served by its stand's app, whose gateway listener is the stand's recorded process, and once paired names the stand's launch). Anything else — a failed or unfinished boot, a stopped launch, another process on the port, a reused pid, a page of another stand — is refused before anything is sent, exit 3. A port is never proof: stands of other sessions take the same slots.
- Slot k is daemon port 47625+10k and CDP port 9333+10k; `boot.mjs` takes the lowest free one, builds the daemon, waits on `/health/check` and the vite URL, and turns onboarding off, the Geniro guide and the offer to move the CLIs' MCP servers (a profile's `settings.json`, `standSettings` in `scripts/stand/lib.mjs`), so neither popup opens on a fresh stand and the Mac's own MCP servers are never listed in a screenshot. It marks the practice offer shown through the app's own settings patch once the renderer is up (`STAND_RENDERER_SETTLE`), so the offer strip is not under the title bar either. The profile lives under `$TMPDIR/geniro-stands/`, never the real one.
- Every process of a stand runs under its own HOME, `<profile>/home`, with `ENABLE_CLAUDEAI_MCP_SERVERS=false` and its claude settings (`.claude/settings.json`, merged into what the profile already holds) denying claude's own artifacts and browser servers, and with `CURSOR_DATA_DIR` and `XDG_CONFIG_HOME` dropped, so the daemon (Settings → MCP servers) and every agent CLI see only the MCP servers of that folder, never the Mac's. `--real-agents` links the Mac's Keychain folder and `~/.codex/auth.json` into that home just before the app starts (a login the profile holds itself stays); a CLI's writes through those links reach the real stores, as they would under the real home, and the agents still run as you, so this hides config and is no sandbox. The links are made all or none, go when a boot fails and when `stop.mjs` runs, whether or not the boot recorded a start; a `--profile` outside the default names is noted in `<tmp>/geniro-stands/<worktree>.logins` before the first link so `stop.mjs` finds it.
- `--built` builds `@geniro/ui` and runs `electron-vite preview` of `apps/ui/out` (its renderer is a `file://` page), and `--app <Geniro.app>` runs a packaged bundle from `build:mac` (never one under `/Applications`, which is the user's own) with the stand's env and `--remote-debugging-port`; a packaged app ignores headless, so its window shows, and never passes `GENIRO_STAND` to its daemon, which then runs as a real profile does. `--remote-access` turns the LAN gateway on for `phone.mjs`, which needs one of the two: a dev stand's gateway answers the phone page 403.
- A stand runs headless by default: its window is never shown, it has no Dock icon and it never takes focus, yet the page paints, reads `visible` and answers every `cdp.mjs` command, screenshots included. `--headed` shows the window as `pnpm dev` does. Headless is `GENIRO_UI_HEADLESS=1`, which a packaged app ignores.
- A stand's daemon runs with `GENIRO_STAND=1` (set by `boot.mjs`): it continues or wakes no run after any stop, its board's autopilot starts no card, no schedule fires by itself (Run now still does), and it restores no monitor a previous daemon left. Every run also carries the profile that started it, so a run copied in from another profile's database is read-only anywhere: never reconciled, continued or given a turn. A stand also treats every run of a database it did not create as copied — rows it finds unstamped, or a whole `geniro.db` cloned from another profile's folder.
- A stand starts no real agent by default. `GENIRO_STAND` does not stop that: a message, a Move stage or a Run now that a person presses starts the run's agent, and a team run's lead starts the members it calls (on the seeded "Release 2.4.0" run Move stage started `claude -p` for the lead, the builder and the reviewer, about $4 on the user's own account); Close goal starts no turn. So `boot.mjs` writes the profile's `settings.json` `cliPaths` for `claude`, `cursor-agent`, `codex` and `grok` as a stub in `<profile>/stand-agents-off/` (`STAND_AGENTS_OFF_SCRIPT`, `standSettings`), leaving a CLI the profile already pins (a seed's stub). The stub answers `--version`, so Settings → Agents reads `0.0.0-stand` and Ready rather than Not installed beside an Install button, and fails every other call: a turn on it ends at once with the error row `<profile>/stand-agents-off/claude exited with code 1: Geniro stand: real agents are off. Boot the stand with --real-agents to run one.` (the chat reads Failed, with Retry on a message; nothing retries by itself). `--real-agents` leaves the CLIs real, and unpins what an earlier boot of that profile pinned, for checking a real turn or an agent's real readiness; it spends the user's own account, so press nothing that sends a turn but a throwaway chat with a minimal message. On a fresh profile the app itself then starts its own `claude` probes at boot (a model probe and the permission-mode probes); by design they stop before a request to the model, but they are real `claude` processes. The JSON line says `realAgents`. `--seed working-threads` starts real turns, so it needs `--real-agents` unless a seed stubs that agent (`all` stubs claude): the boot refuses before it starts the stand.
- `--no-stand-mode` runs the seed and the daemon without `GENIRO_STAND`, as a real profile runs: every boot stamps the unstamped runs it finds as its own, runs continue after a restart, the autopilot and schedules run. It is for checking what a real profile does, and the agent CLIs stay pinned to the off stub there too (only `--real-agents` unpins them): continued runs, the autopilot and schedules would otherwise wake real agents by themselves; the profile is still a scratch one under `$TMPDIR/geniro-stands/` (`--profile` elsewhere is refused), never the user's own. It drops a `GENIRO_STAND` the calling shell sets too.
- `stop.mjs` refuses the main checkout and any path that is not a linked worktree, and signals only processes started in the worktree and their children, never its caller, an agent CLI or anything under `/Applications`. `--launch <id>` stops only that launch: the processes its record names (app, parent, daemon) that are still the same pid and start time, and their descendants — never what it finds by folder or by slot port, which may be a newer launch of the same worktree. A stopped, failed or unfinished launch, a launch of another worktree, a phone's, or one with none of its recorded processes left is refused (exit 2) before anything is signalled; leftovers are for a plain `stop.mjs <worktree>`. A `--app` bundle's own processes are then not taken for an installed Geniro.app. A clean stop marks the launch `stopped`, so its id is refused from then on. A boot that fails stops what it started, then keeps sweeping for a few seconds for any process of its worktree that started after its record and listens on its slot or holds its profile's database (a daemon the app spawned while being stopped).
- A paired phone is `phone.mjs`: a headless Chrome for Testing on a one-off profile under `$TMPDIR/geniro-stands/phones/`, for the stand `--launch` names (checked as `cdp.mjs` checks it), its CDP port that stand's CDP port + 6, opened on that stand's gateway (`getRemoteAccess()` read from the stand, at `127.0.0.1`), then driven with `cdp.mjs <phone launch id> phone <w>x<h> then …`; pair it with the code `cdp.mjs <stand launch id> eval "window.geniro.getRemoteAccess().then(a => a.pairingCode)"` reads. A phone's id is refused once its stand's is. Never start Chrome, Chromium or Chrome for Testing by hand, or from a script, without `--use-mock-keychain --password-store=basic` (`BROWSER_KEYCHAIN_FLAGS` in `scripts/stand/lib.mjs`, the one list): macOS then asks the user for their login Keychain ("Chromium Safe Storage"). Playwright and `agent-browser` add them themselves.

### Before finishing any work

```bash
pnpm full-check         # must pass
```

- It chains `sync:agent-rules --check` → build → check-types → build:tests → lint → test:unit → test:integration. `build:tests`, `test:integration` and `test:e2e*` are placeholders no workspace implements yet.
- `node scripts/perf/full-check-steps.mjs` runs those steps one at a time, each with its whole output in a log file, and prints each step's wall and CPU seconds. Turbo's local cache is shared by every worktree of the clone, so a cold run needs `TURBO_CACHE_DIR` pointed at an empty folder (`scripts/perf/README.md`).
- CI (`.github/workflows/ci.yaml`) and `full-check` both run `lint` without fixing, so run `pnpm lint:fix` and commit its changes when lint fails. CI also runs `pnpm build-storybook`, the only gate that compiles story files, and runs `rebuild:native` before `test:unit`.
- `turbo.json` sets `agentGuidance: false`. If turbo ever injects a managed block into `AGENTS.md`, delete it by hand.

### Packaging (macOS)

```bash
node scripts/make-signing-identity.mjs   # once: the release signing certificate
pnpm --filter @geniro/ui build:mac       # DMG + zip into release/dist/
```

- `build:mac` signs with the certificate named by `GENIRO_SIGN_IDENTITY`, ad-hoc without it. An ad-hoc build looks like a new app to macOS and loses every privacy grant, so the release workflow fails rather than ship one. Details: `.claude/rules/packaging-config.md` → _macOS packaging_.

### Changelog

```bash
pnpm changelog:check    # parse CHANGELOG.md, every changelog/unreleased/ fragment and every release note
pnpm changelog:changes  # every change no stable release carries yet, by kind, with its PR — the input of a release note
pnpm changelog:fold     # move released fragments into CHANGELOG.md (its own PR, never a feature PR; never run unasked)
```

### Releases

- Two channels. Every merge into `develop` publishes a beta, `vX.Y.Z-beta.N`, as a GitHub pre-release (the newest five are kept); a stable `vX.Y.Z` is cut only when the maintainer merges the release PR `develop` → `main` with a merge commit, and only with a new release note (the `release.yaml` guards and the `Release notes` check). The app's Settings → General → Updates picks Stable (default) or Beta.
- After every stable, the release workflow opens `back-merge/vX.Y.Z` → `develop`; the maintainer merges it with a merge commit, and no beta is cut until then.
- An urgent fix goes on `hotfix/<slug>` from `main`, into `main` by PR with a merge commit, a fragment and a short note; it is merged back like any release.
- Workflow logic lives in `scripts/release/` (tested by `scripts/__tests__/release-scripts.test.mjs`); rules: `.claude/rules/changelog.md` → _Release notes_.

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

- Use `pnpm run upgrade`, never bare `pnpm upgrade` (that is pnpm's own `update`).
- It holds back `typescript`, `zod` and `nestjs-zod` (`scripts/upgrade.sh` says why). The `fastify` / `socket.io` pins under `overrides` in `pnpm-workspace.yaml` are set by hand to what the Nest platform packages pin; never move them in an upgrade.
- After an upgrade: `pnpm generate:api` must produce an empty diff, `apps/daemon/src/main.boot.spec.ts` must pass, and drive a real chat turn in the app.
- Commits are conventional (`type(scope): subject`); the husky `commit-msg` hook rejects anything else.
- The husky `pre-commit` hook refuses a staged `.ts`/`.tsx` that git would treat as binary (a NUL in the first 8000 bytes). Write the control character as an escape (`\u0000`).
- Never `--no-verify`.
- `pnpm up-versions` is maintainer-only: it runs `semantic-release --no-ci` locally and cuts a release tag. Releases run in `.github/workflows/release.yaml`; never run it unasked.

### Database schema

- The daemon syncs the SQLite schema additively at launch (`orm.schema.update({ safe: true })`). A new column or table needs nothing more.
- What the sync cannot express (a rename, a data or YAML rewrite) is a step in the daemon's journaled runner (`apps/daemon/src/v1/migrations/`, `apps/daemon/AGENTS.md` → _Migrations_), run BEFORE the sync and recorded in `app_migrations`. Never MikroORM's Migrator, never a raw-SQL migration.
- A `settings.json` key rename or reshape is a step in `apps/ui/src/main/settings-migrations.ts`, applied to the raw file before `readSettings` (`settingsVersion`).

---

## Coding conventions

- Comments: almost never. Names and code carry the meaning. Never write a comment that restates the code, narrates history ("was", "used to", "reported as"), or quotes a user's request or feedback, in any language. The rare exception is one short line on a constraint the code cannot show.
- No `any`: use specific types, generics, or `unknown` with type guards.
- Throw the custom exceptions from `@packages/common` (`NotFoundException`, `BadRequestException`, …). Never swallow errors silently.
- Import shared packages as `@packages/*`.
- Daemon modules and entities: `.claude/rules/daemon-module-structure.md`.
- CLI agent adapters: `.claude/rules/agent-adapters.md`. geniro's MCP tools: `.claude/rules/mcp-tools.md`.
- "Team" is the thing, in code, wire, storage and copy (`Team`, `TeamsApi`, `TeamStoreService`, the daemon's `v1/teams/`). A team is members (each with a public `role`, private `instructions` and an optional `character`), one first-message trigger naming a member, instruction blocks addressed to an audience, and optional stages with responsible members; nothing is wired — any member may call any other. New code says "member". "Graph" and "node" survive for teams written before that (the legacy reader, `teamFromWorkflow`), the stage graph, the stored payload keys `nodeId` / `callerNodeId` / `calleeNodeId`, and the run-state code over the `node_state` table (`NodeStateDao`, `NodeStateWire`, the `runs/:runId/nodes` route). "Workflow" stays only where it is someone else's word: Claude Code's own dynamic workflows (`workflow_info`, `workflow-block.tsx`), GitHub Actions, and the readers of rows stored before the rename.
- Renderer UI follows the design system (see _Design system (renderer)_).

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
- Time is the usual source, since the machine may be starved. In the daemon and UI suites a test's default limit counts the worker's own heartbeats, not the clock (`vitest.test-limit.ts`): 5 s on a free machine, longer on a busy one. `vi.waitFor` and `expect.poll` last as long as the test instead of Vitest's one second, so a wait names no `timeout` and a hand-written one reads no clock. A spec that reads the real process table drops the daemon's own deadline on it (`apps/daemon/src/__tests__/patient-ps.ts`). A test names a limit only when it takes longer than 5 s on a free machine.
- Which tests to write (`.claude/rules/testing.md`): one whose absence would let a real failure reach a user in a main flow (desktop or paired phone), lose data, open access, or break a migration, the release or a process boundary, with no other test catching it; one test per behaviour at the lowest level that shows it; a regression test for a fixed bug that meets this bar.
- Which not to write: secondary UI details (menu placement, focus, labels, hover, ordering, tones), pins of copy, class names or markup (unless a rule names them as a contract), pins of prompt and tool-description wording (a marker or format another process parses stays pinned), mock-only assertions, the same behaviour again in a page or acceptance spec, implementation details, and true duplicates. A case with its own branch, or an input that once broke, is not a duplicate.
- Deleting a test (`.claude/rules/testing.md`): one below that bar may go though nothing else covers it; one that meets the bar goes only when a named remaining test covers the same behaviour.
- No false pins (`.claude/rules/testing.md`).

---

## Constraints (local-first & security)

**No cloud service of geniro's own and no remote code paths.** No geniro backend, telemetry, account or sync. geniro never holds a credential of its own, syncs user data anywhere, or talks to a machine on someone else's say-so. Exactly ten kinds of outbound call are allowed — the user's own login for the user's own data; geniro's own public release metadata and artifacts; an artifact page loading public libraries; the public model price catalog; a CLI vendor's installer on the user's press; an encrypted artifact page sent through the user's own CLI; a gallery picture or a card's media an agent named by URL; the in-app browser; a plugin command the user approved; an MCP server the user added to Geniro — and the LAN gateway, with its public tunnel, is the one inbound exception. The limits of each are in `.claude/rules/network-constraints.md`; read it before adding or changing anything that reaches the network.

**Other hard rules**

- No Python runtime; the whole stack is TypeScript.
- Secrets live in the macOS Keychain only, never SQLite or a file (accepted exceptions: an agent's own share link, key included, also lands in that agent's transcript — see `.claude/rules/storage-split.md` → `artifact_shares`; and the in-app browser's per-chat cookie jars persist in Chromium's own store in plaintext, as Cursor's and VS Code's browsers do — user decision, see `.claude/rules/storage-split.md` → browser jars). The app stores two kinds — a share key (service `geniro.share`, account = share id) and one item per MCP registry server (service `geniro.mcp`, account = server id, `.claude/rules/mcp-registry.md`) — each written through `/usr/bin/security -i` on stdin (`agents/utils/keychain-store.ts`) so it never rides argv. The loopback token in `daemon.json` is not a user secret.
- Child env: `buildChildEnv` (`utils/child-env.ts`) strips every `GENIRO_`-prefixed key, the daemon's own `ELECTRON_RUN_AS_NODE` and every adapter's `auth.isolatedEnvKeys`, then each adapter re-injects only its own `auth.inheritedEnvKeys`. Never un-strip a name: an inherited user credential must not reach another CLI's child. A child whose env sets none of `LC_ALL`, `LC_CTYPE`, `LANG` gets `LANG` = the Mac's locale with `.UTF-8` when installed, else `en_US.UTF-8` (`utils/child-locale.ts`; a Finder launch passes no locale, and coreutils then count bytes). It then adds the kill guard last (`utils/child-kill-guard.ts`, `.claude/rules/daemon-run-processes.md` → Kill guard), so every zsh and bash a child starts refuses a `kill` of PID 1, 0, -1, a macOS system process or more than 60 targets.
- Every child process the daemon spawns registers with `ProcessRegistry`, and every detached group is recorded in the child journal; never spawn an unmanaged child. The three resident owners are the exception to the registry, never to the journal: `AgentSessionRegistry` (kept CLI processes), `EmbeddingProcessService` (the search model's child) and `McpServerProcesses` (the registry's command servers) own their processes, close them on shutdown and from the pidfile and instance-lock hooks, and stay out of `ProcessRegistry`, whose count would block the idle exit and database compaction (`.claude/rules/daemon-embeddings.md`). The reaper never kills on a pid alone: it re-confirms identity through `utils/process-identity` and leaves an unconfirmable entry alone.
- Run-scoped kills (archive, delete, the sweeps) follow `.claude/rules/daemon-run-processes.md`; never widen them.
- Team definitions are YAML; SQLite holds runtime/history only.
- The daemon binds `127.0.0.1` only and gates every non-public route with the per-launch token.
- No tmux or PTY scraping for graph execution. Inspection is a handoff to the user's own terminal (`v1/handoff/`).
- Never use `--no-verify`.

---

## Repository rules

The rules under `.claude/rules/` are part of this file's contract. Claude Code loads each one by itself when a file under its `paths:` is touched; Cursor and Codex read generated copies (`.cursor/rules/<name>.mdc`, `.agents/skills/rule-<name>/SKILL.md`).

On Codex, and on Cursor when the rule is not already in context, open `.claude/rules/INDEX.md` to find the rule for the path you are about to edit, and follow it.

When the first file is not yet known, start at `docs/code-map.md`: task → rule → entry points → layers it crosses, with where the tests are and how to run them.

A new rule gets its row in `.claude/rules/INDEX.md` in the same change, then `pnpm sync:agent-rules`; how a rule is written and generated is in that file.

---

## Architecture

### The daemon (`apps/daemon`)

Full guide: `apps/daemon/AGENTS.md`, with its area rules `.claude/rules/daemon-*.md`. Codex started at the root does not load it (its skill `guide-daemon` points at it); read it yourself before working there. Cross-cutting facts:

- Writes the pidfile (`daemon.json`: pid, host, port, per-launch token, version, entry, startedAt) only after the schema sync and a healthy listen, then prints `GENIRO_DAEMON_READY {port}`. The UI reads host/port from the pidfile and never assumes them.
- Every route needs the per-launch bearer token except the public prefixes `/health` and `/v1/artifacts` and the one exact path `/v1/mcp/oauth/callback`, where an MCP server's sign-in returns (`auth/token.guard.ts`); never put the launch token in a URL. Bind, port, shutdown, env, artifact keys, call tokens and the WebSocket handshake: `apps/daemon/AGENTS.md` → _Daemon endpoints_.

### The UI (`apps/ui`)

Full guides: `apps/ui/AGENTS.md` (renderer shell, design system, settings keys, notifications; the chats, teams and settings pages are `.claude/rules/ui-*.md`) and `apps/ui/src/main/AGENTS.md` (Electron main process: IPC, git and worktrees, daemon supervision, terminal, LAN gateway, app updates, security); macOS packaging: `.claude/rules/packaging-config.md`. Codex started at the root does not load them (skills `guide-ui`, `guide-ui-src-main`); read them yourself before working there.

### Agent instructions — the host preamble and the user's own

- The preamble exists to contradict the CLI's own claim that output goes to a terminal, and to say when each of geniro's own tools is the move. Every claim in it must match this renderer: GFM renders, local-path images render, remote images do not (CSP `img-src 'self' data:`). Never promise remote images or image output blocks, and say nothing about response length.
- Composition, order, per-CLI delivery, and the custom-instruction / reply-language snapshots: `.claude/rules/daemon-agent-instructions.md`. The Settings and team-inspector readouts of it: `.claude/rules/ui-settings.md`.

### The daemon API client (generated — never hand-mirrored)

- `pnpm generate:api` emits a typed client (openapi-generator `typescript-fetch`) into `apps/ui/src/renderer/autogenerated/` from the daemon's OpenAPI document: every wire type (`RunDto`, `ItemDto`, `Team`, …) plus one API class per swagger tag.
- It is committed, excluded from eslint/prettier, and never edited by hand. The renderer never restates a daemon HTTP shape.
- `renderer/daemon-api.ts` is the only hand-written transport: loopback base URL from the pidfile, per-launch bearer token, request timeout, and the error shape `daemon <METHOD> <path> failed (<status>): <detail>`. `createDaemonApis(handle)` binds every API class, one object per daemon launch that every screen shares; the `DaemonApis` interface is the authoritative list.

Daemon side of the contract (zod wire schemas, `@ZodResponse`, operationIds, `setupSwagger` boot checks): `.claude/rules/daemon-module-structure.md`.

### Design system (renderer)

- Rules: `.claude/rules/renderer-design-system.md` and `.claude/rules/renderer-components.md` (both enforced: eslint colour override, `components/catalog-coverage.spec.ts`).
- Themes, theme application and Storybook: `apps/ui/AGENTS.md` → _Design system_.
- The redesign in progress is built to `docs/redesign/` (its `README.md` says how): decisions, mock pages and reference screenshots. An implementation never differs from its reference unnamed.

### Storage split

Where each kind of data lives, and what outlives a run's teardown, in full: `.claude/rules/storage-split.md`.

- **Team definitions → YAML.** Never in SQLite.
- **Plugins → `<userData>/plugins/<slug>.plugin.yaml`**, the approved copy in `.approved/`, backups in `.backups/` (newest 20 per plugin); YAML files, never SQLite or settings.json (`.claude/rules/plugins.md`).
- **Settings → `settings.json`** in the Electron userData dir. The key list is `apps/ui/AGENTS.md` → **Settings keys (`settings.json`).**
- **MCP config → each CLI's own config files**
- **Secrets → the Keychain only.**
- **SQLite (`geniro.db`) → runtime and history only**: `runs`, `items`, `node_state`, and the usage tables.
- **Persist-then-emit** for streamed, replayable data (chat and team-member items): allocate the monotonic `seq`, write the row, then publish.
- **Debug log → 0600 JSONL** under `<userData>/logs/`, rotated. Every entry is scrubbed of registered secrets (`v1/diagnostics/utils/redact.ts`).
- **UI freezes → `<userData>/logs/ui-freezes.jsonl`** (0600 JSONL, moved to `.1` at 1 MB): every time a window — the desktop one or a paired device's — stopped answering, as it saw it (`POST /v1/diagnostics/ui-freezes`, `UiFreezeLogService`; the renderer's `debug/ui-freeze-recorder.ts`). Sizes, screen names, request paths without their query or ids and timings only, never a title or any text, at most six a minute per origin; each is also one `ui` line in the debug log.
- **In-app browser jars → `<userData>/Partitions/geniro-browser-<runId>/`** (Chromium's `persist:` partition, one per chat; user decision: plaintext on disk, like Cursor).
- **Search by meaning → `<userData>/models/<id>-<rev7>/` and `<userData>/embeddings.db`.** The model folder is Electron main's (`main/search-model/`): downloaded when the user turns the feature on, kept when it is turned off, deleted by the user (Settings → Search, Settings → Storage).
- **Pasted images → `<userData>/attachments/<runId>/`.** Only `{id, mediaType}` rides the item payload; never put blobs in the DB.
- **Member pictures → `<userData>/avatars/<sha256>.<ext>`** (`POST /v1/teams/avatars`, png/jpeg/webp/gif judged by bytes, at most 1 MB).
- **Uploaded files (phone) → `<userData>/chat-uploads/<uuid>/<name>`** (`POST /v1/chats/uploads`), collected by the teardown of the run whose user messages name them.
- **Published artifacts → `<userData>/artifacts/<runId>/<artifactId>/v<N>.html`** plus `meta.json` (version, serving key). The `show_artifact` row carries only the descriptor.
- **Configurations geniro made → `<userData>/agent-configs/<cli>/<slug>/`**
- **Task worktrees → `<userData>/worktrees/<taskId>/`**, registry `<userData>/worktrees.json` (`apps/ui/src/main/worktree-service.ts`).
- **What the data folder holds, and its clean-ups → Settings → Storage** (`v1/storage` in the daemon, `app-storage.ts` in main). Every delete is a press with a confirm; chats go only through the archive sweep's teardown.
- **Daemon inspector**: the `daemonInspect` setting (off by default) spawns the daemon with `--inspect=127.0.0.1:47619` (never node's default 9229). The flag goes before the entry script, or node passes it to the daemon as an argument.

---

## A note on vendored packages

`packages/{common,http-server,metrics,mikroorm}` are copied from the sibling Geniro monorepo; keep changes minimal so fixes flow between the repos. The deliberate local changes: `.claude/rules/vendored-packages.md`.
