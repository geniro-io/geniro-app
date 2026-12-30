# apps/ui

The Electron app: main process, preload and React renderer (electron-vite). This file keeps what holds for every change to the renderer. The main process: `apps/ui/src/main/AGENTS.md`. Which rule and files a task needs: `docs/code-map.md`.

## Renderer shell

- **The phone page is not a secure context** (the gateway serves plain http): use `renderer/random-id.ts`, never `crypto.randomUUID`, and `renderer/clipboard.ts`, never `navigator.clipboard`. A secure-context-only API passes every test and fails only on the phone.
- A page of the shell is a `pageChunk` drawn inside a `SectionPage` (`renderer/page-chunk.tsx`, `renderer/components/section-page.tsx`): its code is read ahead while the window is idle, and its header stays on screen meanwhile. A bare `lazy` blanks the page on its first visit.
- A link that opens an item on another page notes the jump (`noteJump` in `app/use-way-around.tsx`), and the item’s back arrow and the first word of its path ask `useWayBack` first, so both lead to one place; a deeper level of the same item keeps its own crumbs.
- A chunk-load failure reloads the page once (`renderer/stale-bundle.ts`); a second one within 30 s shows the error instead of looping.
- Phone is below `sm` (640px): pages under `components/bottom-tab-bar.tsx`; above it the main menu, a list where the page has one, and the content.
- **Five sections** (user decision 2026-12-27), the same in the main menu and a phone's tabs: Chats, Tasks, Projects, Agents, Settings (`NAV_ITEMS`). A section of several pages (`sectionPages`: Tasks · Initiatives · Scheduled; Agents · Teams · Knowledge · Connections) holds them as rows under it in the menu (user decision 2026-12-29, replacing the column beside the rail), its first page being the section's own row. Every page of such a section also draws them as tabs under its header, on every client and whatever the menu shows (`section-tabs`, drawn by `SectionHeader` alone; a page of one item keeps its breadcrumb; user decision 2026-12-30). Usage is a section of Settings, which keeps its own column and gets no rows in the menu (user decision); there is no More page.
- **The main menu** (`main-menu`, state in `use-main-menu.ts`): 208px beside the page (`nav-menu`) from a 1200px window up, folded to the 64px rail (`nav-rail`) below it; what the user chose is kept for each of the two apart. A section is open until the user folds it, and nothing but the user opens it again: folded, it still draws the page on show. From the rail the whole menu opens over the page and moves nothing (user decision 2026-12-29, never a panel for one section): on a tap or on →. A mouse opens nothing, it only lights a tile and presses it (user decision 2026-12-30). Under the open menu the rail is `inert`. Every row leaves through `leaveFor` (typed text) and `openFromMenu`: from its own section a page shows its list (Chats and Settings, whose list stands beside the page, keep what is open), from another one it opens as it was left (user decision 2026-12-29): the list's filter, search and scroll, the open task, agent, team, project with its part, schedule or document, and the project Connections was narrowed to. What was deleted meanwhile gives way to the list without a word (`kept` of a page's request). It lasts for the session alone; a link and a phone's tab open what they always did. ⌘B hides the page's own column where it has one (the chat list, the list of settings) and folds the menu or keeps it open elsewhere; the button in the title bar, or at the menu's foot in a browser, does so everywhere. A count stands once: on its page's row, on the section only for the pages that are not drawn (`pagesWait`).
- An address once given out keeps opening (`#/stats`, `#/more`, `#/workflows`, `#/settings/mcp` in `routing.ts`).
- On screen: Needs you, Connections, Agent apps, Usage, Saved prompts, Initiative, Later, Phone access. In code, wire and storage these stay inbox, mcp, agents, stats, fastActions, epic, backlog, remote-access.
- Phone keyboard: a phone surface fixed to the window stands over `visualViewport` while the keyboard is up (`components/use-visible-viewport.ts`): iOS keeps the window as tall under the keyboard and pans the page, Android shrinks the window (`keyboard-shrinks-page.ts`, never asked of iOS), so check both. The app's own page does the same while a chat's field is typed in, so the chat's header stays (`useVisiblePage`), and that page scrolls by one pixel with no overscroll: without it iOS gives a swipe on the messages to its document, which drags the header off screen; iOS would still scroll the page to the tapped field, unless it finds the field transparent for the frame of the focus (`holdPageStill`). A script never focuses a field when that raises a keyboard nobody asked for (`focusRaisesKeyboard`).
- Phone history: each detail page holds one marked entry (`components/use-phone-back-entry.ts`), and every way back goes through `history.back()` (`renderer-overlay-primitives.md` → _Phone history_). The shell's hash sync passes `history.state` through `replaceState`, never `null`.
- The window never scrolls (`html, body, #root { overflow: clip }`). A full-screen view scrolls an outer pane and caps width with a separate inner column, never one element for both.
- Keyboard shortcuts are rows of `shared/shortcuts.ts`, read by the menu, the matchers, the ⌘/ dialog and every `Kbd`; never spell a chord anywhere else. Window-wide chords go through `useGlobalChord`. A bare key never acts inside a text field, the terminal or the browser pane, except in an empty message field that shows a suggested reply, where Tab and → take it and Esc hides it; Esc stops a turn only from the thread composer with nothing open above it.
- In-app notices go through the one host (`useNotice`), never placed by a screen.
- A Settings note under a control is one line: what flipping it does, plus the one consequence nobody would guess.

### Title bar

- Desktop window only, the only drag region (`.app-drag`); a control inside it needs `.app-no-drag`. It carries no title, and never a flex `gap`.
- `TRAFFIC_LIGHT_*` and `TITLEBAR_CONTENT_INSET` live in `shared/contracts.ts` because main positions the buttons; `trafficLightPosition.y` and `h-titlebar` move together. Re-measure before changing them.
- One alert line sits under it (`components/alert-strip.tsx`): the connection outranks resource alerts. It is the one banner that pushes the page down (user decision 2026-12-21), never an overlay. It never shows a socket's own words or an address, and stands only after a first failed attempt or drop. A surface drawn over it repeats it, warnings included, without the buttons that leave the surface (`CoveredAlertStrip`).
- Background work is read on its announce and after a reconnect, never by polling; process figures are polled only while their panel is open.

## Specs

- `src/__tests__/setup.ts` gives each file Node's own globals, a new jsdom window (`fresh-globals.ts`) and a fresh module registry. Pin a time zone with `vi.stubEnv('TZ', …)`. A package that keeps state of its own between files (`refractor`'s grammars) goes into `server.deps.inline`. What a file must put back, and time limits: root `AGENTS.md` → _Testing conventions_.
- jsdom computes no layout: a spec pins the DOM fact that decides a layout (which element scrolls, the class, document order), never a measured position.

## Projects and the board

- Lists are the daemon's, re-read on their announce and after a reconnect. The board reads one at a time (`useBoard`): an announce during a read is served by one more after it, never by dropping the running one, which would stop the board under a steady stream of changes; only an answer sent before the window's own write is dropped. Cards and queue are drawn only for the project they were read for. Pickers read `useProjectRefs`, so an autosave of a project's texts never re-renders Chats.
- Instruction edits quote `instructionsRevision`; a `409 PROJECT_INSTRUCTIONS_DRIFT` keeps the typed text and offers a reload.
- The new-chat composer holds its project as `{projectId, source}`: picking one by hand moves the folder to that project's, a later folder change keeps the project and the pill names both, `folder` sends nothing (the daemon resolves it the same way), a cleared chip sends an explicit null.
- Queue figures are the daemon's queue read, one per project, never per card; an unread queue draws no figure and a failed re-read keeps the last one. Nothing announces a hold or a usage limit lapsing, so the board re-reads at the soonest one.
- Card edits are optimistic (`useBoard.updateTask`): in-flight edits are re-applied over reloads, an answer older than a newer edit is ignored, a refused edit is undone only in fields that still hold it. Never build the page's fields from the saved card alone.
- Typed text is let go only once the daemon has it: a create or Run dialog closes on acceptance, a refused title stays in `titleDrafts`, a refused description in `descriptionDrafts`, a refused project text in `projectTextDrafts`, so leaving the card or page never loses it. Each is a `KeptMap` (`renderer/kept-map.ts`), and what is being typed goes in as the page goes (`usePageLeaving`), so a reload or a quit keeps it too. Edits the user is asked about before leaving (`useUnsavedEdits`) are never kept this way: Reload Without Saving drops them. A description is sent with the text it was typed over (`expectedDescription`): the daemon decides a conflict, never the board's copy alone.
- A board error belongs to the project its write named, never to the board on view when the answer lands.
- **Every project in one list** (user decision 2026-12-28; it replaces one project at a time). Tasks, Initiatives and Scheduled share one project choice (`geniro:tasks:project`), All projects until the user picks one. The choice only narrows what is drawn: the board reads every project at once, and a card's key, folder, worker, queue, instructions, initiatives and blockers come from the card's own project, never from the choice. Opening a task or an initiative never changes it. While all are listed, a row names its project, the order is by priority, no drop writes a place, and saved filters are away, since each belongs to a project. A single project counts as chosen. Epics stand among the tasks of a view, in the group of their own status (user decision), and have a list (`#/initiatives`) and a page of their own (`epic-page.tsx`); `openTask` sends an epic's id there, and an epic is never dragged or moved by key (`movable`), its status being its plan's. Everything else that counts or takes tasks reads `work`, without epics. Grouping, ordering and hidden properties (`board-display.ts`) are this device's drawing alone: they never write a position, and a drop has a place only in one project's manual order grouped by status. A phone draws the same list, its columns never.
- What a row says at its right edge is one word from one function (`rowStateOf`), the Inbox's own word first (`needOf` over `inbox.view.needs`; its Retry reads Failed): never count or name a wait beside it. Waiting for another task outranks "Can't start". Why a task cannot start is told from the queue's `kind` in `blocked-words.ts`, one sentence for the page and the autopilot's panel; the daemon's own text stands only behind Details.
- An epic's plan is approved by the revision on screen. The same `EpicAsk` stands on its page, in the thread that asks (`EpicThreadAsk`) and in the Inbox; never draw a second one.
- The New task dialog is hidden, not unmounted, so its reset on open also clears staged uploads. `createTask` creates the card first, then writes the pictures and repoints the references.
- No caption line sits in a column (user decision). Whether an agent works a card is the queue's `working`, whatever the column; `active` counts the autopilot's slots only, and the autopilot's button and panel state those against its limit, never `working`. Deleting a card whose agent works stops the run first (`stopAgent` on the delete), since the delete prunes its worktree; the board may not know an agent works, so a `409 TASK_AGENT_WORKING` turns the open confirmation into that offer.

## Usage (`stats/`)

- Chart colours come from `stats/charts/chart-theme.tsx` only.
- Line counts are measured in the renderer against a daemon-held baseline (`use-line-snapshots.ts`), by the machine that holds the folder, silent on a phone. A git check that merely failed answers `null`; never replace a baseline over a timeout. Every path that stops or restarts the daemon first has the windows flush in-flight measurements (`main/line-measurement-flush.ts`).
- `dayRangeTitle` reads local days, never `iso.slice(0, 10)`. `formatUsd` is pinned to `en-US`. `formatPercent` never rounds up to a whole the value did not reach.

## Design system

Rules: `renderer-design-system.md`, `renderer-components.md`. Not covered there:

- Main applies the theme: `main/native-appearance.ts` sets `nativeTheme.themeSource`, and `createWindow` reads the window background from `shared/themes.ts` before any stylesheet exists. `applyTheme` is the only exported way to apply one, because it also repaints the window.
- Storybook is dev only and binds `127.0.0.1` explicitly (its default would serve the workspace over the LAN). `.storybook/preview.tsx` never sets `data-theme` itself and installs the `window.geniro` stub before any other import.
- xterm and ANSI output are themed from tokens. `ESC[90m` means dim and must never map onto `--ansi-black`. A copy of command output hands over `stripAnsi(text)`.

## Settings keys

`settings.json` is owned by `main/settings.ts`. `interface Settings` in `shared/contracts.ts` is the key list; this holds what the type does not say.

- Values whose vocabulary is the daemon's stay opaque strings, validated against the generated enum. Bounds shared with the daemon are twins.
- A malformed value falls back to its default; a nested object is salvaged field by field and a list entry by entry, so one broken entry never costs the rest.
- **Migrations**: a key rename or reshape is a step in `main/settings-migrations.ts`, applied to the raw JSON before the first `readSettings`, with the file backed up first. A step leaves a key already in the new shape alone and never overwrites a target key. A step that throws leaves the file as it was, and until it succeeds a write replaces only the keys it changes. `settingsVersion` is main's alone.
- Nested objects are patched through `patchSettings`; `updateSettings` replaces one whole.
- A screen's copy of `fastActions`, `runConfigs` or `configProfiles` is never written back: every change is an edit handed to `rewriteSetting` (`renderer/rewrite-setting.ts`), made on the stored list and refused by main when that list moved meanwhile.
- **Pushed to the daemon** on every write that changes them and every daemon start (`main/*-push.ts` through `onSettingsWritten`), held there in memory: `agentOptions`, `geniroTools`, `codeModeBridges`, `commandCenterInstructions`, `keptSessionIdleMinutes`, `keptSessionLimit`, `agentsAtOnce`, `sharing`, `memory` (with `memoryAutoForgetAfterDays`, `memoryRemoveNotUseful`), `knowledge`, `lessons`, `suggestedReplies`, `resourceAlerts`, `semanticSearch`, `voiceInput` (its mode, with the model's folder), `toolCallLogRetentionDays`, `commitAttribution`, `pullRequests` (its `offSince` and `followSince` are stamped by main and dropped from any patch).
- **Refused from a paired device** (`REMOTE_REFUSED_SETTINGS_KEYS` and `updateSettingsRemotePolicy` are the list): `cliPaths`, `daemonInspect`, `sharing`, `updateChannel`, `semanticSearch`, `voiceInput`, `lessons`, `suggestedReplies`, `resourceAlerts`, the memory sweeps, `toolCallLogRetentionDays`, the MCP migration keys, `practice`.
- `fastActions`, `runConfigs` and `configProfiles` are three hand-managed features: never fold two together, nor into `recentConfigDirs`. Nothing adds or evicts an entry, and order is preserved.
- `lastAnalysisConfig` holds an analysis's own approval; a team's or project's chat keeps its own in `lastChangeChatApproval`, so an analysis's auto-approve never reaches a chat whose changes wait on the user's press.
- `archiveRetentionDays` (null by default) and `toolCallLogRetentionDays` arm permanent deletions. `memoryAutoForgetAfterDays` only forgets, never purges. `sharing.autoRevokeAfterDays` is null by default.
- `voiceInput.mode` is main's: `offer` (the button is there, its press offers the model), `on`, `off` (no button). It changes only through `setVoiceInputEnabled`, `downloadSpeechModel` and their undoing; a renderer's settings write keeps the stored one.
- `semanticSearch` is off by default; turning it on downloads the model, turning it off keeps the files. Word search is untouched.
- `onboardingProgress` names its step, never numbers it. A re-run of onboarding writes nothing while stepping through but a path the user pins, and is drawn over the shell: unmounting the shell ends every open terminal.
- `machines` holds a name, an address, a `geniroId` and how it is entered (the name of its key and the server's public host key), never a key or a session. It is refused from a paired device, and a Geniro without a window does not read it.
- `unendedSignIns` holds, for a server taken off the list, which sign-in its vendor did not confirm as ended: its id, the server's name and when. Main writes it, `forgetUnendedSignIn` takes one out, and a paired device only reads it.
- `machineFiles` holds, per project folder, whether its settings files may go to a machine of the user's; no answer means ask before a start. It is written through `allowMachineFiles` alone, by the owner's phone too: a phone names only a folder a chat was started in, or a project answered before. A project's folder and `recentFolders` open nothing: a phone can save the first, and may pick for the second only what a project or a chat has.
- `practice`: a step is done only from what the daemon reports about a sample item, never from a press. Removal deletes only the recorded sample ids, and only while they are still the practice's own (`sample-items.ts`).
- `lastSeenChangelogVersion` is written only by the renderer in a packaged build (`changelog.md`).

## System notifications

The renderer decides when (`renderer/notifications/run-notifications.ts`); `main/notifications/` decides whether and posts, and `notifier.ts` is the only file that touches a notification API (Electron's `Notification`, never `node-notifier`).

- The rules read display statuses, never the daemon's row, over `runs + offScopeRuns`, because "absent" reads as deleted. `notificationsEnabled` and `notificationEvents` are read at the moment of posting.
- Every banner about a thread is one event of `NOTIFICATION_EVENTS`, never two (`notificationEventOf`): a finish that recorded something for the user, and `notify_user`, are a decision. Other notices follow `notificationsEnabled` alone.
- What the user is watching is still sent to main (`watched`), which posts nothing for it. A phone never posts, tests or counts. Electron cannot read the macOS permission: main keeps only what macOS last answered, in memory, and it is never called allowed before a post was answered.
- The Dock count is the one "needs you" number (`needsYou`, `ui-chats-layout.md` → _The Inbox_; `useDockBadge`), sent by the desktop window alone; main clears it when that window's page is gone.
- A run seen for the first time never notifies. A cancelled turn is not announced; a failed one is. The open chat is withheld only while the window has focus and Chats is on screen.
- A turn output of a still running monitor opened (`hostTurn`) is a `monitor` event, off by default.
- A turn that ends with a command still running is announced provisionally and withdrawn if the run goes back to work, unless its agent marked its answer or recorded the outcome. Never guess with a timer.
- A plugin's message is the event `plugin`, on by default, posted when the plugin wrote it and withheld while the manager's chat is watched. It names no thread, carries only the plugin's name and how many items wait, never their words, and opens the manager's chat.
- Each daemon-raised notice (`notify_user`, a share sign-in, a resource alert, filed lessons) is posted once; a share's never carries the link.

## Sidebar

- The unread mark is the daemon's: `attentionAt` later than `seenAt`, both only moving forward. Report "seen" only while the thread is actually watched (`useWindowWatched`).
- How far a thread was read is the daemon's too: `lastReadRootSeq`, one position for every device, apart from the unread mark (`ui-chats-transcript.md` → _How far a thread was read_).
- What waits on the user is `chats/waiting.ts` over `boardWaitsOf`, one reading for every count, badge and ⇧⌘J. It never moves a row by itself (user decision). A `decision` wait carries its words, and the strip above the composer draws those, never the run row's, so the label cannot stand without them.
- A flag never replaces or changes the thread's live state (user decision 2026-12-11): state and flag stand side by side.
- An unknown run is adopted by fetching that one row, never by re-listing, and only on an announce of it doing something. `placeRun` re-files a row; `dropRun` is for permanent delete only; neither re-lists.
- Neither a scope switch nor the dates on show (**Today** and the rest, user decision 2026-12-25) ever close the open thread: only the archive takes it away. A change to a row goes through `patchRuns` or `placeRun`, which reach the rows kept off the list too. Row actions read `run.archivedAt`, never the scope.
- The archive and Show all are paged by last activity (`order: 'activity'`), the order the list draws; the desk never is paged.
- Archive is the row action; permanent delete exists only inside the archive. Archiving a running chat asks first, because it cancels the turn. Deleting a group releases its chats.
- Auto-file matches the longest `autoCwd` segment-wise, and a team claim outranks a folder's; adding a rule does not sweep existing chats.
- The row is one activatable element, so nothing inside it may be a control. A group header's state comes from its rows' badges, never the daemon's `status`.
- Drafts, the queue and turn-end banners stay per device.
