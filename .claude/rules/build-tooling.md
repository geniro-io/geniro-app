---
description: Turbo inputs, linter and toolchain pins, dependency upgrades, patches
paths:
  - "package.json"
  - "apps/*/package.json"
  - "packages/*/package.json"
  - "pnpm-workspace.yaml"
  - "turbo.json"
  - "apps/*/turbo.json"
  - ".oxlintrc.json"
  - "eslint.config.mjs"
  - ".swcrc"
  - "vitest*.ts"
  - "patches/**"
  - "scripts/upgrade.sh"
  - "scripts/__tests__/turbo-inputs*"
---
# Build tooling

## Turbo and linters

- `apps/ui/turbo.json` drops `^build` from the UI's tasks, so a daemon or package edit replays them from turbo's cache. That is sound only while the UI imports no workspace package, which eslint enforces; a change that needs such an import restores `^build` there and lifts the rule.
- Every file outside a workspace's `src/` that one of its tasks reads, the oxlint, ESLint, Prettier and Vitest configs included, must be listed in that task's `inputs` (root, `apps/ui` and `apps/daemon` `turbo.json`), or a stale cached result passes. `scripts/__tests__/turbo-inputs.test.mjs` fails on a relative path it finds unlisted.
- `oxlint` runs with `--no-ignore=vcs`: by default it skips what `.gitignore` names, and ESLint does not.
- `oxlint` and `oxlint-tsgolint` are exact pins, moved together; `oxlint`'s peer range names the oldest `oxlint-tsgolint` it takes.

## Upgrades

- `pnpm run upgrade` holds back `typescript`, `electron`, `zod` and `nestjs-zod` (`scripts/upgrade.sh` says why). The `fastify` / `socket.io` pins under `overrides` in `pnpm-workspace.yaml` match what the Nest platform packages pin; never move them in an upgrade.
- After an upgrade: `pnpm generate:api` must produce an empty diff, `apps/daemon/src/main.boot.spec.ts` must pass, and drive a real chat turn in the app. After an Electron upgrade also run the plugin page's network probe on a stand (`network-constraints.md`, item 11).
- `patches/` removes the `process.title` line of Vitest's watchdog: under Electron-as-node on macOS it puts an "exec" icon in the Dock on every test run. pnpm refuses the install once the patched version is gone; re-check the new `dist/workers/watchdog.js` before moving or dropping the patch.
