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
---
# Settings

## The screen

- Sections and their order: `settings/settings-sections.ts`; Settings opens on General (user decision). A count stands only where something waits on the user, and every Settings count reads the one `settingsWaitingCounts`. A section draws no title, lead or icon of its own, and no group in it repeats the page's title. Integrations alone explains itself, in its first group (user decision): a group for each outside service, Slack before GitHub and GitLab, whose lists answer late and grow, so nothing to press stands under a list still being read. Opened by a link on another page, it scrolls to the service that link is about (`opensAt`) and leads back there.
- A row is its name, at most one short line (`description`) and its control. `help` draws a "?" and is for what one line cannot say; `why` is onboarding's alone; a renamed row keeps its former name in `words`, so search still finds it; `within` tells apart a label that could be any setting's. All of it lives once, in `settings/catalog/<section>.ts`, and the row spreads `settingRow(entry)`. A row hidden on a paired device is `desktopOnly`.
- A row a paired device can only read shows its value and "On your Mac" (`OnYourMacValue`) in place of the control; the sections only the Mac can change are one line of the phone's list, and their addresses still open it. Integrations works on a phone for GitHub and GitLab; Slack there is a row that says so and asks the daemon nothing.
- What a page announces stands in `PageBanner`, above the scrolled rows; on Usage at the foot of the scroll, so no figure moves. A row that opens something is a `PressRow`; a row's ⋯ is `ActionMenu`.
- Search opens a row wherever it hides: a section that folds rows passes them to `useFoundSetting`, which unfolds them before the row is highlighted.
- Memory, Lessons and Knowledge read and write their nested object through `useNestedSetting`: one field a write, read again on `onSettingsChanged`, so a phone and the Mac never put back each other's values.
- Every settings write goes through `useSettingsSave().track` under the keys it writes, so the header reads Saving…, Saved or Not saved with Retry, and a refused write keeps its Retry until the same key is written again. Free text saves through `useDebouncedPersist`; an unsavable value stays on screen with its error and is never written.
- Settings reads settings.json again on every change announce and after a reconnect, and puts it on screen except where a write is under way or refused (`isCurrent`). Until the first read lands its sections draw no control, and a failed one offers Retry: an empty field there would be typed over the stored text.
- The custom instructions, the manager's (`commandCenterInstructions`) and the reply language go through `useStoredText`: a write lands only over the text this page last read. When both sides changed, neither is written until the user picks Reload or Keep mine.
- Settings are never hidden behind a tab, and what waits on the user shows first (user decision).
- Lists are the daemon's, re-read on their change announce and after a reconnect, never folded or edited in place. Usage figures are never polled.
- Never offered on a paired device: Storage, memory import and export, permanent delete, opening Finder, a new configuration, a destination's sign-in, the raw tool log's retention.

## Sign-in

- `use-cli-login.ts` is the one controller for a CLI's sign-in, `use-share-sign-in.ts` for a share destination's, kept apart on purpose; `components/cli-login-progress.tsx` is the one panel. Signing in never opens a terminal.
- `starting` is set synchronously before the await and cleared in `finally`; buttons are disabled meanwhile, because a second press invalidates the first challenge.
- A login macOS refuses to read is `loggedIn: null`, "Sign-in unavailable": no Sign in button, no sign-in notice. On `sign_ins_changed` screens read again over the last detection and probe nothing; an ended sign-in is read again then too, and its panel goes once the account works (`overtakenBy`).
- A server sign-in settles when the daemon sees it connect; the renderer never polls the listing.

## Agents and MCP

- An agent-specific setting is drawn in that agent's row from capabilities `options[]`; no card names a CLI's switch.
- A new configuration merges the ticked MCP servers and never overwrites a name it already has; the entry is saved before the CLI's sign-in starts.
- MCP Add and Edit JSON write at user scope to the listing's profile, never to a folder nor a member's `mcpDisabled`. A JSON save carries the version it was read at. Plugin servers are `plugins[]` beside the server rows, never rows.
- A plugin's Review… opens the chat block's own dialog, also as **Review its tools…** for an approved plugin with agent steps; there is no Run now (user decision): Check now is in its block. Its schedule is changed here and in the block by one control (`chats/plugin-schedule.tsx`).
- Deleting a plugin names what it keeps and leaves it unless the box is ticked. **Plugin data** in Storage shows only while some plugin keeps something, a deleted one's too, or while search opened it.

## Custom instructions

- Editing or clearing the custom instructions never changes a chat that already started. `commandCenterInstructions` is pushed on every change and is not snapshotted per run.
- The preamble, the per-CLI notes and the block sizes are read from the daemon (`GET /v1/capabilities`, `POST /v1/teams/instruction-sizes`), never restated in the renderer.

## Storage

- A clean-up is the daemon's job: the page polls `GET /v1/storage/job` one request at a time, never the measuring `GET /v1/storage`. Compact is scheduled and the page restarts the daemon, which compacts before it serves anything. Main asks again right before that restart and refuses it while any agent works; the marker then waits for the next start, and the page says so for as long as it holds the other clean-ups. Desktop only.
- Archived chats are deleted with the daemon's own cutoff posted back verbatim (`archivedBefore`): the page never computes a date and deletes what it showed.
- A part past `STORAGE_LARGE_BYTES` / `STORAGE_VERY_LARGE_BYTES` says Large or Very large in words (user decision); only what destroys something is red.

## Memory and lessons

- `useMemoryEditor` is the one entry form of Settings, a team's page and the thread's card: every way out of typed text asks first, a list read again never closes it, and a stale save keeps the text and shows the entry as it stands.
- A refused press says so beside itself: Undo of the last clean-up in its own row, one in the clean-up dialog on a line that stays in sight while the list scrolls. That dialog keeps one height, so its tabs never move as a list loads, fails or comes back, and a form scrolls its buttons back into sight when a refusal is added above them.
- An agent's entry not yet approved offers Approve; which entries the index may list: `daemon-memory.md` → _What a run carries_.
- Least used draws no filters; its batch Forget asks nothing, since Undo covers it; a row's own Forget asks (user decisions). Arming automatic forgetting confirms with the daemon's figure first. The sweep is the daemon's.
- A merge keeps the narrower scope by default, so a project's facts never turn global unasked.
- An import sends only preview keys plus the chosen type and scope; the daemon re-reads the text. AI sorting and checking run only on the user's press, on the Mac, in batches twinned with the daemon's caps (`TRIAGE_BATCH`, `CHECK_BATCH`); a judged note is never asked again, the first failure stops the rest, and Stop says the batch already asked is still billed.
- Never ticked by default: a note already imported, forgotten earlier or like an existing entry, one the AI sort did not keep, and in the clean-up any entry with a warning, the AI's suggestion included. A tick is the user's review.
- A near-duplicate refusal vouches for every handle an earlier refusal of the same text named; the vouch drops once the text or target changes.
- A lesson's targets, room and scope are the daemon's; `lessons-payload.ts` and `moveUp` are its twins. The archive dialog offers Extract lessons only when the estimate finds signals; with no box shown (no signals, or the estimate not read) the archive carries no choice, so the settings decide.

## System analysis and tool usage

- The scope and its limit are read from the daemon before Start, asked again with its `readingId` until it answers; Start waits for that reading first, so the start itself never reads the period; a start opens the report as a system chat, under `SYSTEM_ANALYSIS_TIMEOUT_MS`: cut at the default limit it reads as failed while the paid run goes on. It can be started from a paired phone too (user decision).
- Errors count every call that ended in an error, refused ones included, everywhere. A group under `minComparedTurns` is marked as not compared, and a figure an agent does not report is a dash.

## Git and commits

- An address, name or template past the daemon's bounds is held on screen, never written; the preview is built by `shared/commit-identity.ts`.