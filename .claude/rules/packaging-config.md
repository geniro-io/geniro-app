---
description: Packaging config — an env-signal branch must own every value it controls
paths:
  - 'scripts/**'
  - 'apps/ui/electron-builder.yml'
---

# Packaging config

## One branch owns every value an env signal controls

- A script that branches on an env signal sets every config value that decision controls, from one branch; never pin one of them in the tool's own config file, where it silently overrides the branch.
- `scripts/build-mac.mjs` branches on `GENIRO_SIGN_IDENTITY`, so `apps/ui/electron-builder.yml` never pins `identity` or `forceCodeSigning`. Values that do not vary with signing (`notarize: false`, no `publish` block) stay in the yml.

## macOS packaging (`pnpm --filter @geniro/ui build:mac`)

- Each half (shell app, daemon under `Resources/daemon`) is staged with `pnpm deploy --prod` and `inject-workspace-packages`. Never pass `--legacy`: it re-resolves ranges against the registry, so the build ships versions nothing tested.
- `GENIRO_SIGN_IDENTITY` names the self-signed certificate from `scripts/make-signing-identity.mjs`. Without it the build is ad hoc and says so. The script reads the bundle's requirement back.
- Privacy grants are tied to the designated requirement. An ad-hoc build looks like a new app to macOS and loses every grant, so the release workflow fails rather than ship one. A grant recorded under an ad-hoc build is dead even though it shows as on; the fix is on the machine: `tccutil reset <Service> io.geniro.desktop`, then relaunch (diagnose with `/usr/bin/log stream --level debug --process tccd`).
- Releases are not notarized, so the Homebrew cask and the install script strip quarantine.
- A TCC-denied folder passes `stat` and `access` and fails only on open: `resolveValidDirectory` opens it and refuses `FOLDER_NOT_READABLE`. The purpose strings are in `electron-builder.yml` `extendInfo`.
