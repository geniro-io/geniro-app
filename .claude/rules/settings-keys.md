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
  - "apps/ui/src/main/ipc-schemas*"
  - "apps/ui/src/renderer/dictation/voice-input*"
---
# Settings keys

- Values whose vocabulary is the daemon's stay opaque strings, validated against the generated enum. Bounds shared with the daemon are twins.
- **Migrations**: a key rename or reshape is a step in `main/settings-migrations.ts`, applied to the raw JSON before the first `readSettings`. A step never overwrites a target key, and one that throws leaves the file as it was.
- Nested objects are patched through `patchSettings`; `updateSettings` replaces one whole.
- A screen's copy of `fastActions`, `runConfigs` or `configProfiles` is never written back: every change is an edit handed to `rewriteSetting` (`renderer/rewrite-setting.ts`), made on the stored list.
- **Refused from a paired device**: the keys of `REMOTE_REFUSED_SETTINGS_KEYS` and `updateSettingsRemotePolicy`.
- `fastActions`, `runConfigs` and `configProfiles` are three hand-managed features: never fold two together, nor into `recentConfigDirs`. Nothing adds or evicts an entry, and order is preserved.
- `lastAnalysisConfig` and `lastChangeChatApproval` stay apart, so an analysis's auto-approve never reaches a chat whose changes wait on the user's press.
- `archiveRetentionDays` (null by default) and `toolCallLogRetentionDays` arm permanent deletions. `memoryAutoForgetAfterDays` only forgets, never purges. `sharing.autoRevokeAfterDays` is null by default.
- `voiceInput.mode` is main's: it changes only through `setVoiceInputEnabled`, `downloadSpeechModel` and their undoing; a renderer's settings write keeps the stored one.
- Turning `semanticSearch` off keeps the model's files.
- A re-run of onboarding is drawn over the shell: unmounting the shell ends every open terminal.
- `practice`: a step is done only from what the daemon reports about a sample item, never from a press. Removal deletes only the recorded sample ids, and only while they are still the practice's own (`sample-items.ts`).
- `lastSeenChangelogVersion` is written only by the renderer in a packaged build (`changelog.md`).
- `machines` holds a name, an address, a `geniroId` and how it is entered (the name of its key and the server's public host key), never a key or a session. It is refused from a paired device, and a Geniro without a window does not read it.
- `unendedSignIns` holds, for a server taken off the list, which sign-in its vendor did not confirm as ended: its id, the server's name and when. Main writes it, `forgetUnendedSignIn` takes one out, and a paired device only reads it.
- `machineFiles` holds, per project folder, whether its settings files may go to a machine of the user's; no answer means ask before a start. It is written through `allowMachineFiles` alone, by the owner's phone too: a phone names only a folder a chat was started in, or a project answered before. A project's folder and `recentFolders` open nothing: a phone can save the first, and may pick for the second only what a project or a chat has.
- **Agent-changed settings** (`app-settings.ts`): only `APP_SETTINGS_MASK` is pushed, never `cliPaths`, `daemonInspect` or `sharing`. Search by meaning goes first, through `searchModel.setEnabled`, and a failure there writes nothing.

## Data-loss rules

- Removing or renaming a key destroys what it held: `readSettings` keeps only known keys and `writeSettings` rewrites the whole file. Migrate (`settings-migrations.ts`) or export first.
- An unparseable file is copied aside to `settings.json.corrupt-<timestamp>` (0600) before any write. A file that cannot be read is never overwritten.
