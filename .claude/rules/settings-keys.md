---
description: settings.json — migrations, data-loss rules, keys pushed to the daemon, refused from a phone or changed by an agent
paths:
  - "apps/ui/src/main/settings*"
  - "apps/ui/src/main/app-settings*"
  - "apps/ui/src/main/*-push*"
  - "apps/ui/src/main/practice-folder*"
  - "apps/ui/src/shared/contracts*"
  - "apps/ui/src/renderer/rewrite-setting*"
  - "apps/ui/src/renderer/onboarding/**"
  - "apps/ui/src/renderer/practice/**"
  - "apps/daemon/src/v1/app-settings/**"
---
# Settings keys

`settings.json` is owned by `main/settings.ts`. `interface Settings` in `shared/contracts.ts` is the key list; this holds what the type does not say.

- Values whose vocabulary is the daemon's stay opaque strings, validated against the generated enum. Bounds shared with the daemon are twins.
- A malformed value falls back to its default; a nested object is salvaged field by field and a list entry by entry, so one broken entry never costs the rest.
- **Migrations**: a key rename or reshape is a step in `main/settings-migrations.ts`, applied to the raw JSON before the first `readSettings`, with the file backed up first. A step leaves a key already in the new shape alone and never overwrites a target key. A step that throws leaves the file as it was, and until it succeeds a write replaces only the keys it changes. `settingsVersion` is main's alone.
- Nested objects are patched through `patchSettings`; `updateSettings` replaces one whole.
- A screen's copy of `fastActions`, `runConfigs` or `configProfiles` is never written back: every change is an edit handed to `rewriteSetting` (`renderer/rewrite-setting.ts`), made on the stored list and refused by main when that list moved meanwhile.
- **Pushed to the daemon** on every write that changes them and every daemon start (`main/*-push.ts` through `onSettingsWritten`), held there in memory. `pullRequests.offSince` and `followSince` are stamped by main and dropped from any patch.
- **Refused from a paired device**: the keys of `REMOTE_REFUSED_SETTINGS_KEYS` and `updateSettingsRemotePolicy`.
- `fastActions`, `runConfigs` and `configProfiles` are three hand-managed features: never fold two together, nor into `recentConfigDirs`. Nothing adds or evicts an entry, and order is preserved.
- `lastAnalysisConfig` holds an analysis's own approval; a team's or project's chat keeps its own in `lastChangeChatApproval`, so an analysis's auto-approve never reaches a chat whose changes wait on the user's press.
- `archiveRetentionDays` (null by default) and `toolCallLogRetentionDays` arm permanent deletions. `memoryAutoForgetAfterDays` only forgets, never purges. `sharing.autoRevokeAfterDays` is null by default.
- `voiceInput.mode` is main's: `offer` (the button is there, its press offers the model), `on`, `off` (no button). It changes only through `setVoiceInputEnabled`, `downloadSpeechModel` and their undoing; a renderer's settings write keeps the stored one.
- `semanticSearch` is off by default; turning it on downloads the model, turning it off keeps the files. Word search is untouched.
- `onboardingProgress` names its step, never numbers it. A re-run of onboarding writes nothing while stepping through but a path the user pins, and is drawn over the shell: unmounting the shell ends every open terminal.
- `practice`: a step is done only from what the daemon reports about a sample item, never from a press. Removal deletes only the recorded sample ids, and only while they are still the practice's own (`sample-items.ts`).
- `lastSeenChangelogVersion` is written only by the renderer in a packaged build (`changelog.md`).
- **Agent-changed settings** (`app-settings.ts`): only `APP_SETTINGS_MASK` is pushed, never `cliPaths`, `daemonInspect` or `sharing`. A card's change is applied by the one window that wins it, compared key by key with the card's "was" value in one synchronous write, under the remote policy `updateSettings` has. Search by meaning goes first, through `searchModel.setEnabled`, and a failure there writes nothing. The window then sends the outcome as `card_report`, which the agent's call waits for.

## Data-loss rules

- Removing or renaming a key destroys what it held: `readSettings` keeps only known keys and `writeSettings` rewrites the whole file. Migrate (`settings-migrations.ts`) or export first.
- An unparseable file is copied aside to `settings.json.corrupt-<timestamp>` (0600) before any write. A file that cannot be read is never overwritten.
- Every write is announced to every window (`onSettingsChanged`); a paired device hears it from the daemon (`app_settings_changed`). The payload is empty.
- `theme` gets no `??` default, since `readSettings` always merges defaults; the picker shows `useThemePreference`, never a copy of its own.
