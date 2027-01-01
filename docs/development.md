# Development guide

[Back to the README](../README.md).

You need Node ≥ 24.15, pnpm 11 (via `corepack`) and the Xcode Command Line
Tools, which compile `better-sqlite3` only on a machine its bundled binaries
do not cover. 24.15 is the first Node 24 whose sockets have `setTypeOfService`,
which `apps/ui/src/main/fetch-dispatcher.spec.ts` replaces to reproduce macOS
refusing it; on an older one that spec fails.

```bash
pnpm install
pnpm rebuild:native   # check better-sqlite3 loads under Electron's Node (required)
pnpm dev              # launch the Electron app, which spawns and supervises the daemon
pnpm full-check       # what CI runs; run it before a pull request
```

- Every other command, the code conventions and the hard rules:
  [the root AGENTS.md](../AGENTS.md).
- Where the code for a task lives, and the rule that covers it:
  [the code map](code-map.md).
- A running app on a scratch profile with demo conversations:
  [`scripts/stand/README.md`](../scripts/stand/README.md).

## Architecture

A pnpm + Turbo monorepo. The Electron app supervises a bundled local daemon
over loopback; the daemon is where every agent actually runs.

```
apps/
  ui/               @geniro/ui       — Electron main + preload + React 19 renderer (electron-vite)
  daemon/           @geniro/daemon   — NestJS loopback daemon over @packages/http-server + MikroORM/SQLite
packages/
  common/           @packages/common — app bootstrapper, pino logger, exceptions
  http-server/      @packages/http-server — NestJS + Fastify host: health, swagger, helmet, validation
  metrics/          @packages/metrics — Prometheus metrics
  mikroorm/         @packages/mikroorm — base entity/DAO + MikroORM module (SQLite driver)
```

- **The daemon is a separate engine.** The UI starts it as a child process
  (`ELECTRON_RUN_AS_NODE`), waits for its health check, then loads the renderer.
  The daemon writes a pidfile (pid, host, port, per-launch bearer token) once it
  listens, and the UI finds it by reading that file. A relaunched UI reuses a
  daemon that is still running.
- **Every fact about a CLI lives in that CLI's adapter**
  (`v1/agents/adapters/<cli>/` in the daemon, `main/agents/<cli>.ts` in Electron
  main), so adding a CLI does not mean adding branches across the app.
- **Electron main owns git and the network edge**: worktrees and branches, `gh`
  and `glab`, the updater, the in-app terminal and browser, the Wi-Fi gateway.
- **Storage**: team definitions are YAML files, settings are `settings.json`,
  secrets are in the macOS Keychain, and SQLite holds runtime state and history.
- **The renderer's daemon client is generated**: the daemon's zod schemas become
  its OpenAPI document, and `pnpm generate:api` writes the typed client.
- **Toolchain**: swc compiles the daemon and `packages/*` to CommonJS;
  electron-vite builds the UI; `tsc --noEmit` type-checks separately.
- `packages/*` are taken from the sibling [Geniro](https://github.com/geniro-io)
  monorepo and kept close to it, so fixes can move between the two.

## Releasing

A push to `develop` or `main` runs `.github/workflows/release.yaml`. It cuts a
beta or a stable only when its guards pass, so a push can release nothing. The
two channels, who merges what and what each guard needs:
[AGENTS.md → Packaging, changelog and releases](../AGENTS.md#packaging-changelog-and-releases).

`semantic-release` picks the version and tags it, and a draft GitHub Release is
created. The `build-app` job (on a macOS runner) imports the signing certificate
from the `GENIRO_SIGNING_P12` / `GENIRO_SIGNING_P12_PASSWORD` repository secrets
(create them once with `node scripts/make-signing-identity.mjs`), runs
`build:mac`, attaches `Geniro-<v>-arm64.dmg`, `-arm64-mac.zip` and
`SHA256SUMS.txt`, and publishes the release. Without the secrets the job fails
instead of shipping a build that would reset every user's macOS permissions.

A draft left by a failed build is rebuilt and published by running the workflow
by hand with its tag (**Actions → Release → Run workflow**, or
`gh workflow run release.yaml -f tag=<tag>`); it builds that tag's commit and
refuses a release that is already published.

While GitHub is short of Macs, `.github/workflows/release-mac-retry.yaml` does
this for the newest beta: when its `build-app` got no machine, the run is
started again 20 minutes later, up to ten attempts in all. While another release
run waits or runs it holds back, and asks again when that run ends. It never
touches an older beta, a stable, or a build that failed for any other reason,
and stays out once a person has started the workflow by hand after the beta was
cut; its log says which.

Runs are queued, one per push. A run whose branch moved on while it waited
publishes nothing and ends green, since the newest run releases every commit
since the last tag.

**Homebrew tap auto-bump** (optional): the tap repo `geniro-io/homebrew-tap`
holds the cask ([`packaging/homebrew/geniro.rb`](../packaging/homebrew/geniro.rb)
is its starting point). To have each stable release update the cask (a beta
never does), set the repo
**variable** `HOMEBREW_TAP_REPO=geniro-io/homebrew-tap` and the **secret**
`HOMEBREW_TAP_TOKEN` (a PAT with write access to the tap). With the
variable unset the `bump-cask` job is skipped; with it set and the token missing
or expired, the job fails on purpose.

## Counting defect sources

Every `fix` pull request names the change that introduced the defect (`Defect source: …`; [AGENTS.md](../AGENTS.md#issues-and-pull-requests)).

Take the PRs merged in a window that starts after #1307 merged (before it a missing line means unknown, not zero) and ended at least 14 days ago. The figure is the share of them that a fix PR merged within the next 14 days names as source with severity high or medium; each source PR counts once, however many fixes name it. Report fix PRs without the line separately, as unknown. Read the lines from merged PR bodies, from the window's start to 14 days past its end: `gh pr list -R geniro-io/geniro-app --state merged --search "merged:YYYY-MM-DD..YYYY-MM-DD" --limit 1000 --json number,title,mergedAt,body`. At 1000 results the list is cut: split the date range and merge the parts by PR number.
