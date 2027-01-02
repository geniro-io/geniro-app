---
description: Settings pages — rows, saving, search, a CLI's sign-in, agents and MCP, custom instructions, Storage, Memory, Lessons, System analysis
paths:
  - "apps/ui/src/renderer/settings/**"
  - "apps/ui/src/renderer/components/memory-*"
  - "apps/ui/src/renderer/components/use-memory-*"
  - "apps/ui/src/renderer/components/lessons-*"
  - "apps/ui/src/renderer/chats/lesson*"
  - "apps/ui/src/renderer/use-cli-*"
  - "apps/ui/src/main/app-storage*"
  - "apps/ui/src/renderer/use-share-sign-in*"
  - "apps/ui/src/renderer/components/cli-login-progress*"
  - "apps/ui/src/renderer/components/action-notice*"
  - "apps/ui/src/renderer/components/use-debounced-persist*"
  - "apps/ui/src/renderer/chats/memory-tool-row*"
  - "apps/ui/src/renderer/chats/own-tool-call*"
  - "apps/ui/src/renderer/components/on-your-mac-value*"
  - "apps/ui/src/renderer/chats/plugin-schedule*"
  - "apps/ui/src/shared/commit-identity*"
  - "apps/daemon/src/v1/agents/utils/commit-identity*"
---
# Settings

## The screen

- Settings opens on General (user decision). A count stands only where something waits on the user, and every one reads `settingsWaitingCounts`. Integrations alone explains itself, in its first group (user decision): a group for each outside service, Slack first, so nothing to press stands under a list still being read.
- A row is its name, at most one short line (`description`) and its control. A renamed row keeps its former name in `words`, so search still finds it. A row's texts live once, in `settings/catalog/<section>.ts`, and the row spreads `settingRow(entry)`. A row hidden on a paired device is `desktopOnly`.
- A row a paired device can only read shows its value and "On your Mac" (`OnYourMacValue`) in place of the control.
- What a page announces stands in `PageBanner`, above the scrolled rows; on Usage at the foot of the scroll, so no figure moves.
- Search opens a row wherever it hides: a section that folds rows passes them to `useFoundSetting`, which unfolds them before the row is highlighted.
- Memory, Lessons and Knowledge read and write their nested object through `useNestedSetting`, one field a write, so a phone and the Mac never put back each other's values.
- Every settings write goes through `useSettingsSave().track` under the keys it writes, or the header cannot say it was refused. Free text saves through `useDebouncedPersist`; an unsavable value stays on screen with its error and is never written.
- The custom instructions, the manager's (`commandCenterInstructions`) and the reply language go through `useStoredText`: a write lands only over the text this page last read.
- Settings are never hidden behind a tab, and what waits on the user shows first (user decision).
- Usage figures are never polled.
- Never offered on a paired device: Storage, memory import and export, permanent delete, opening Finder, a new configuration, a destination's sign-in, the raw tool log's retention.

## Sign-in

- `use-cli-login.ts` is the one controller for a CLI's sign-in, `use-share-sign-in.ts` for a share destination's, kept apart on purpose.
- `starting` is set synchronously before the await. Sign-in buttons are disabled meanwhile, because a second press invalidates the first challenge.
- A server sign-in settles when the daemon sees it connect. The renderer never polls the listing for it.

## Agents and MCP

- A new configuration merges the ticked MCP servers and never overwrites a name it already has.
- MCP Add and Edit JSON write at user scope to the listing's profile, never to a folder nor a member's `mcpDisabled`.
- A plugin has no Run now in Settings (user decision): Check now is in its block. Its schedule is changed here and in the block by one control (`chats/plugin-schedule.tsx`).

## Custom instructions

- The preamble, the per-CLI notes and the block sizes are read from the daemon (`GET /v1/capabilities`, `POST /v1/teams/instruction-sizes`), never restated in the renderer.

## Storage

- A clean-up is the daemon's job: the page polls `GET /v1/storage/job` one request at a time, never the measuring `GET /v1/storage`. Main asks again right before the restart that compacts the database and refuses it while any agent works.
- Worktrees are listed at once and counted after everything else is on screen. Until each has a size (`bytes: null`) no total or bar reads as whole, and a count that failed, or read a worktree only in part, is never a size.
- A part past `STORAGE_LARGE_BYTES` / `STORAGE_VERY_LARGE_BYTES` says Large or Very large in words (user decision); only what destroys something is red.

## Memory and lessons

- `useMemoryEditor` is the one entry form of Settings, a team's page and the thread's card: every way out of typed text asks first, a list read again never closes it, and a stale save keeps the text and shows the entry as it stands.
- Least used draws no filters; its batch Forget asks nothing, since Undo covers it; a row's own Forget asks (user decisions).
- AI sorting and checking run only on the user's press, on the Mac, in batches twinned with the daemon's caps (`TRIAGE_BATCH`, `CHECK_BATCH`). A judged note is never asked again, and Stop says the batch already asked is still billed.
- Never ticked by default: a note already imported, forgotten earlier or like an existing entry, one the AI sort did not keep, and in the clean-up any entry with a warning, the AI's suggestion included. A tick is the user's review.
- `lessons-payload.ts` and `moveUp` are twins of the daemon's choice of a lesson's targets, room and scope.

## System analysis and tool usage

- A start of the system analysis runs under `SYSTEM_ANALYSIS_TIMEOUT_MS`: cut at the default limit it reads as failed while the paid run goes on. The analysis can be started from a paired phone too (user decision).
- Errors in tool usage count every call that ended in an error, refused ones included, everywhere. A group under `minComparedTurns` is marked as not compared.

## Git and commits

- The preview of a commit identity is built by `shared/commit-identity.ts`, the twin of the daemon's `agents/utils/commit-identity.ts`.
