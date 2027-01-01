---
description: Settings pages — Storage, Lessons, Knowledge, Memory, System analysis, agents and MCP, custom instructions, sign-in
paths:
  - "apps/ui/src/renderer/settings/**"
  - "apps/ui/src/renderer/knowledge/**"
  - "apps/ui/src/renderer/components/memory-*"
  - "apps/ui/src/renderer/components/use-memory-*"
  - "apps/ui/src/renderer/components/lessons-*"
  - "apps/ui/src/renderer/chats/lesson*"
  - "apps/ui/src/renderer/use-cli-*"
  - "apps/ui/src/renderer/code-accounts/**"
  - "apps/ui/src/renderer/tasks/run-task-sign-in*"
  - "apps/daemon/src/v1/code-accounts/**"
  - "apps/ui/src/main/app-storage*"
  - "apps/ui/src/renderer/use-share-sign-in*"
  - "apps/ui/src/renderer/components/cli-login-progress*"
  - "apps/ui/src/renderer/components/action-notice*"
  - "apps/ui/src/renderer/components/use-debounced-persist*"
  - "apps/ui/src/renderer/chats/memory-tool-row*"
  - "apps/ui/src/renderer/chats/knowledge-tool-row*"
  - "apps/ui/src/main/settings-*"
---
# Settings

## The screen

- Sections and their order: `settings/settings-sections.ts`; Settings opens on General (user decision). Usage is one of them and draws `stats/Stats.tsx`, a page with a header of its own. A count stands only where something waits on the user, and every Settings count reads the one `settingsWaitingCounts`. A section draws no title, lead or icon of its own, and no group in it repeats the page's title. Integrations alone explains itself, in its first group (user decision 2026-12-30). It holds a group for each outside service: Slack, then Linear and Jira, then GitHub and GitLab. `gh` and `glab` answer late and their lists grow, so nothing to press stands under a list still being read, and the trackers and accounts are drawn once Slack's own reads are through. Opened by a link on another page, it scrolls to the service that link is about (`opensAt`) and leads back there from its header, whatever it shows; no other section has that arrow on a desktop.
- A row is its name, at most one short line (`description`) and its control. `help` draws a "?" and is for what one line cannot say; `why` is onboarding's alone; a renamed row keeps its former name in `words`, so search still finds it; `within` tells apart a label that could be any setting's. All of it lives once, in `settings/catalog/<section>.ts`, and the row spreads `settingRow(entry)`. A row hidden on a paired device is `desktopOnly`.
- A row a paired device can only read shows its value and "On your Mac" (`OnYourMacValue`) in place of the control; the sections only the Mac can change are one line of the phone's list, and their addresses still open it. Integrations is not one of them: a phone works with the GitHub and GitLab accounts there, sees whether Linear and Jira are connected (the Mac alone connects and signs in), and Slack is a row that says so and asks the daemon nothing.
- What a page announces stands in `PageBanner`, above the scrolled rows; on Usage at the foot of the scroll, so no figure moves. A row that opens something is a `PressRow`; a row's ⋯ is `ActionMenu`, a menu on the Mac and a bottom sheet on a phone.
- Search opens a row wherever it hides: a section that folds rows passes them to `useFoundSetting`, which unfolds them before the row is highlighted.
- Memory, Lessons and Knowledge read and write their nested object through `useNestedSetting`: one field a write, read again on `onSettingsChanged`, so a phone and the Mac never put back each other's values.
- Every settings write goes through `useSettingsSave().track` under the keys it writes, so the header reads Saving…, Saved or Not saved with Retry, and a refused write keeps its Retry until the same key is written again. Free text saves through `useDebouncedPersist`; an unsavable value stays on screen with its error and is never written.
- Settings reads settings.json again on every change announce and after a reconnect, and puts it on screen except where a write is under way or refused (`isCurrent`). Until the first read lands its sections draw no control, and a failed one offers Retry: an empty field there would be typed over the stored text.
- The custom instructions, the manager's (`commandCenterInstructions`) and the reply language go through `useStoredText`: a write lands only over the text this page last read. When both sides changed, neither is written until the user picks Reload or Keep mine.
- Settings are never hidden behind a tab, and what waits on the user shows first (user decision).
- Lists are the daemon's, re-read on their change announce and after a reconnect, never folded or edited in place. Usage figures are never polled.
- Never offered on a paired device: Storage, memory import and export, permanent delete, opening Finder, a new configuration, a destination's sign-in, the raw tool log's retention.

## Data-loss rules

- Removing or renaming a key destroys what it held: `readSettings` keeps only known keys and `writeSettings` rewrites the whole file. Migrate (`settings-migrations.ts`) or export first. Two clean breaks are on record (`agentOptions`, question cards' `questions`); the next one migrates.
- An unparseable file is copied aside to `settings.json.corrupt-<timestamp>` (0600) before any write. A file that cannot be read is never overwritten.
- Every write is announced to every window (`onSettingsChanged`); a paired device hears it from the daemon (`app_settings_changed`). The payload is empty.
- `theme` gets no `??` default, since `readSettings` always merges defaults; the picker shows `useThemePreference`, never a copy of its own.

## Sign-in

- `use-cli-login.ts` is the one controller for a CLI's sign-in, `use-share-sign-in.ts` for a share destination's, kept apart on purpose; `components/cli-login-progress.tsx` is the one panel. Signing in never opens a terminal.
- `starting` is set synchronously before the await and cleared in `finally`; buttons are disabled meanwhile, because a second press invalidates the first challenge.
- A login macOS refuses to read is `loggedIn: null`, "Sign-in unavailable": no Sign in button, no sign-in notice. On `sign_ins_changed` screens read again over the last detection and probe nothing; an ended sign-in is read again then too, and its panel goes once the account works (`overtakenBy`).
- A server sign-in settles when the daemon sees it connect; the renderer never polls the listing.

### GitHub and GitLab

- The logins are `gh`'s and `glab`'s own, listed by the daemon (`v1/code-accounts`) and never stored. `code-accounts/use-code-accounts.ts` reads them and `use-code-sign-in.ts` is the one controller of a sign-in, for setup's code step, Settings → Integrations and **Run task** alike; the code is drawn by `components/device-code-panel.tsx`. The browser opens on the user's press, on the device they hold.
- Only an answer that names the login says signed out. No network or no answer reads "Couldn't check" over the logins last known, with no Sign in.
- A sign-in leaves the account `gh` works as where it stood, unless GitHub is known to refuse that one (user decision 2026-12-30), ends when its screen goes away or the window is closed (on macOS that only hides it: `onWindowClosed`), never when it loses focus, and is joined, never doubled, by a second press. When `gh` would not go back, the sign-in ends with a line that says so.
- **Use by default** never touches `gh`'s own active account: the choice is Geniro's (`daemon-run-processes.md` → _GitHub account_). Choosing the account `gh` itself uses stores none, so the default follows Terminal again. A chosen default that is signed out keeps its row, with **Stop using by default**. It and **Sign out…** name the projects they change.
- **Run task** (user decision 2026-12-30) warns only of a missing login or CLI at the host of the folder's repository, or, at GitHub, of an account GitHub says cannot push there, always with one press: a menu of the accounts that can, even of a single one, since the row cannot hold every login whole, or **Add account** where none can. It is silent about a host neither CLI knows and an access that was not read, and never holds the run. On a paired device, in a folder no thread works in, one plain line says that this could not be checked there: the accounts alone never tell which one a repository needs.

## Agents and MCP

- An agent-specific setting is drawn in that agent's row from capabilities `options[]`; no card names a CLI's switch.
- A CLI update runs in main; the card keeps no running flag.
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
- Worktrees are listed at once and counted after everything else is on screen. Until each has a size (`bytes: null`) no total or bar reads as whole, and a count that failed, or read a worktree only in part, is never a size. The total's card keeps one height from the count to its end: in a narrow window its state holds room for two lines (`min-h-[2lh]`), and its legend names a part that is still to be counted.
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

## Knowledge

- A document's text is drawn as Markdown, one the user never reviewed included (user decision 2026-12-23), with Show plain text in its ⋯. When the view drops something without a trace (`hidesSource`), one plain line says so. What waits for review is drawn raw or as a diff, never as Markdown, and the edit form is a plain text field with no live preview.
- A form left with typed text is held by the shell (`KnowledgeDraft`) while the page is off screen and opens again as it was. A request from another screen asks before it replaces typed text.
- Entering the page opens no document by itself but the one that stood open when the menu's section was left. What waits stands on top in a To review group and nowhere else in the list, and `KnowledgeReview` is the one component every place reviews in (the page, the manager chat's card).
- The list groups documents by place, by last read or not at all (`use-knowledge-view.ts`, kept on the device) under bands that fold; a title loses its place's name at the start there, never in the document's head. The daemon applies every condition of the filter (`KnowledgeNarrowing`), and the list reads every page of the answer, so a band counts all it holds; a search is one page, the best 200. What waits is read apart, every page too: when that read fails the last whole list stays. A list that could not be read again says how old it is, why, and offers Try again. A narrowed list says to what, a chip a condition. The daemon announces no agent's read, so a row takes the last read of the document opened from it, and the list is read again when the page comes back to it.
- A `409 KNOWLEDGE_STALE` keeps the typed text and offers Reload, which asks before it drops it; a stale proposal offers its text, never Approve.
- A save quotes the document as the form was opened on it (`editing`), never what was read since. Every way out of a form with typed text asks first; while it asks, the page holds no Back entry.
- An open document is one column: the title, when to read it, then who reads it, whether every new chat lists it, when it was read and its version, which opens Versions. Edit, Reject and Approve stand in the page's header, on a phone Reject and Approve in the dock.
- An open Approve or Reject question belongs to one revision: another one taking its place closes it, and a newer one is named as such.
- **Moving**: an open document's place (Who can read it) is edited in its form, and a changed place or handle is checked before the save (`MovePreviewField`; what the preview says: `daemon-knowledge.md` → _Moving and managing_).
  - The check stands beside Who can read it, in a box of a fixed height whose room is kept before anything is picked, so the text field never moves; on a phone it stands under the field and says so meanwhile. Who gains and who loses the document always shows there, cut with an ellipsis if need be; any other line shows whole or not at all, and Show all opens them all.
  - Save sends ONE request: the move with the consent of the check on screen, and the changed text with it. Save is held, a keyboard submit too, while the check of the place and handle on screen has not answered, failed or found the handle taken (`moveSendable`). A `409 KNOWLEDGE_CHANGED` checks again and asks for a second look before saving.
  - When the move gains readers, the box also says they can read the text this save replaces (`rewritesText`).
  - A place deleted meanwhile is an error on Who can read it, never on the short name, and the check runs again once the list drops it. A deleted place shows its last name and "(deleted)", never its id; the name is cut before that mark.
- A change proposed before its document moved (`revision.movedFrom`) is shown as such on the review bar, the phone's dock and the manager chat's review; its Approve names the place it stands in now and sends it (`approvalOf`). A `409 PROPOSAL_MOVED` reads the revision again, as `PROPOSAL_STALE` does.
- Delete… asks once, names the document and how many versions go with it, offers Archive instead for an active one, and goes out as ONE request pinned at the document the dialog shows, never at what changed behind it. A failure stays in the dialog; a document that changed meanwhile is shown there as it stands now for a second press.
- An archived document offers Restore in place of Approve and of a version's restore.
- Any other action's error stands between the head and the scrolled text, never inside the scroller, where a long document hides it, until the next open document or a success; while the list is on screen it stands over the list. What an action did is said by the in-app notice.
- A document deleted elsewhere closes with its dialog and is named, "<title> was already deleted."; an open edit form stays with its text and Save off until it is closed. The page reads nothing of a document its own press deletes.
- The transcript's knowledge row (`chats/knowledge-tool-row.tsx`) re-reads its documents when it opens, in the run's own places or the place its call named. A document the result marked (`#<id>`) is matched by that id alone and reads as gone when only another document holds its handle; an old row with no mark is matched by handle and level. A history, version or archived line is words only, never looked up or opened. A search whose result came back with no text (cursor) asks the daemon the same search again.

## System analysis and tool usage

- The scope and its limit are read from the daemon before Start, asked again with its `readingId` until it answers; Start waits for that reading first, so the start itself never reads the period; a start opens the report as a system chat, under `SYSTEM_ANALYSIS_TIMEOUT_MS`: cut at the default limit it reads as failed while the paid run goes on. It can be started from a paired phone too (user decision).
- Errors count every call that ended in an error, refused ones included, everywhere. A group under `minComparedTurns` is marked as not compared, and a figure an agent does not report is a dash.

## Git and commits

- An address, name or template past the daemon's bounds is held on screen, never written; the preview is built by `shared/commit-identity.ts`.