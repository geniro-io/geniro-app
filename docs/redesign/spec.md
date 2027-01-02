# Geniro redesign — spec

**Changed 2026-12-27.** These replace what the steps below say about the same things:

- Navigation: five sections on the rail and in the phone's tabs: Chats, Tasks (Tasks, Initiatives, Scheduled), Projects, Agents (Agents, Teams, Knowledge, MCP servers), Settings (with Usage). No More page. The pages of a section are rows under it in the main menu, which the owner opens and folds (owner, 2026-12-29; "The main menu" after step 7), and tabs under the header of each of those pages, on every client (owner, 2026-12-30).
- The left column of Chats and Settings can be put away, and the main menu folds to the 64px rail, which opens it over the page on a tap or on →.
- Names on screen: Needs you (Inbox), MCP servers, CLIs, Usage (Stats), Saved prompts (Fast actions), Initiative (Epic), Later (Backlog), Phone access (Remote access).
- Settings (replaces Step 11's pages): Notifications is a page of its own, Search is part of Knowledge and search, Memory has no tabs and holds Learn from finished chats as a page inside it, and a row is a name, one line and a control. On a phone Voice, Storage and Sharing are one line, and a row only the Mac can change shows its value and "On your Mac".
- Tasks (replaces the header, the row and the task page of the board step): two buttons, after Linear (owner, 2026-12-28): Filter holds the views, the saved filters and what to narrow by; Display holds list or board, grouping, ordering, the properties shown and Task instructions. Autopilot says its state in words; its panel holds the slots in use against the limit, then every waiting task in three groups, Needs you, Next (numbered in the order they start) and Can’t start yet (owner, 2026-12-30). A row reads priority, key, type, title, then at the right label pills, the initiative, one state and the due date; a group's head is a band inset 8px from the list's edges, with its name, count and +, which a phone does not draw; rows are indented under the group's status icon (owner, 2026-12-30, after Linear), and the day each task was created stands last. On a phone the row's second line wraps rather than cut the project name, and the creation date stays at the row's bottom right. Initiatives stand in the group of their status with their progress. A board card: key and who works it, status and title, pills, the day it was created. The task and the initiative are one scroll with no tabs on both clients, and the task's neighbours are in its ⋯. New task shows Type, Status and Agent; the rest is under Add. On a phone Tasks, Initiatives and Scheduled are one row of tabs.
- Tasks from Linear and Jira (owner, 2026-12-30): a linked task keeps its Geniro key; the tracker's mark, key and status stand as one pill before the labels, and the status gives way first: in a narrow list and on a phone only “Not found” stands beside the key. The page says it in one line under the title, the mark, the key that opens the issue, the status, how old the text is and Refresh, on the first screen of every client; there is no block of its own at the right, which on a phone stands under the report and the description. Take tasks is a button before New task, an icon in a narrow header and on a phone, where autopilot then says only its state. Its window (owner, 2026-12-31; it was one list to tick, with no preview) is 1040 wide: at the left the issues under the tracker's own statuses, the started ones first and those already on the board folded at the end, a row reading box, priority, key, type, title and due date; at the right the issue on show with its fields as pills and its text. Ticking and looking are two presses. On a phone it is a sheet with the list alone, a row of two lines, and a tap opens the issue over it, with Back to the list and Select this task at the foot. Linear and Jira stand as their own logos wherever they are named, never as a letter. Over the list one line says how many tasks on show are linked and how old the oldest text is, with Refresh at its far edge; while nothing is linked it is not there.
- Knowledge and Connections (replaces the cards and the narrow column of step 9 and of the MCP pages; owner, 2026-12-31, after Linear): both lists fill the page as Tasks does, one-line rows in columns under group bands 8px from the edges, with Filter in a panel and a chip a condition under the header. Knowledge groups by who can read a document, by last read or not at all, and Display holds that, the ordering and what a row says; To review is a band on top, with who proposed what and when. Connections keeps the project as a button of its own beside Filter (State, Comes from), since it changes what a switch is for. A document is one centred column of 768px with no side panel: the title, when to read it, then chips for who reads it, In every new chat with its switch, the last read and the version, which opens Versions. Edit, Reject and Approve are in the page's header. The form has When to read and Who can read it over the text, with what a move does beside the field. On a phone the readers are in the head, the rest is a card under the title, and Reject and Approve are docked.
- Projects (replaces the gallery and the project page of the projects step): the list is a table after Linear (owner 2026-12-28), one row per project, and the whole row opens it: the dot and the name, never cut; who does the work, with the faces; the open tasks as a number and a thin bar split by status; now: how many tasks need you, then how many are being worked on; the last activity, the newest entry in the project's chats and team runs. A cell with nothing to say is blank, and so is a last activity that is not known. In Now, "Autopilot stopped" (or "Autopilot needs a list") stands alone; "Autopilot waits until …" shows only when nothing needs you and nothing is being worked on. The ⋯ shows on hover, on focus, while its menu is open and always on a touch screen. A list narrower than 960 drops the bar and the last activity; narrower than 760, and on a phone, a row is two lines: the name and the last activity, then who and now. A phone row has no ⋯. On a phone the project's ⋯, a saved setup's ⋯ and the delete question are sheets from the bottom edge. The project page says what the project is first, then lists settings (owner 2026-12-28): the description, four lines then Show more, with a pencil that opens Project details, or Add a description; one line of facts under it, the folder with copy (not on a phone, whose header names it), the task key and how the tasks stand ("3 open tasks · 1 needs you · 1 working"), which opens them; then Who does the work, one row (the whole row opens the picker, the picture opens the agent or team; the team's own agents are not listed), and the agents that live only here, What agents know and use, whose rows name what they hold ("Code style, Releases, +1"), and How they work; Knowledge, which is another section, is a link at the foot with its document count and how many wait. A page with a parent has a back arrow left of its crumbs. Open tasks and Edit by chatting are in the header, and wide buttons under the name on a phone. Saved setups replaces Run configurations. A row that follows Settings says Same as Settings and the value.
- Scheduled (replaces the page and the panel of its step; the list changed 2026-12-28): one list of every project's schedules with no column of projects, and a filter in the header that picks one project (All projects by default, remembered on the device and shared with Tasks and Initiatives). A row names its project while all are listed, and shows the next run or one state with one button; a schedule is a page with no tabs, whose facts open the form at their field; the form reads What to do, Name, When as one sentence, Agent. Times follow the Mac's 12 or 24 hour clock.
- Teams: a stage is edited in the panel beside the list and saved as it is typed, with no dialog and no Done; Statistics is Results (the table near the end, "Results").
- Phone: a press is at least 44, the create button is a labelled pill over the tabs, and a page covers the whole screen inside the safe area.
- Chat list: one button beside the title narrows it (it was All / Waiting / Working and a filter icon), the Needs you card with its edges, the same whatever the list shows (owner, 2026-12-28), whose head is the Manager row: with nothing left the card fades and the row stays alone (owner, 2026-12-30), the card in the list is a preview with no buttons of its own, a question's options included, and a press opens it (owner, 2027-01-01), rows without the agent's or team's name, group controls in one ⋯.
- New chat: the place is a chip in the message box, not a pill under the heading; saved prompts, files and skills are under **+**; under the box at most three saved setups (it was both saved prompts and configurations).
- Details (it was the inspector with tabs): one list in a 328px column, each row opening its page in the same column with Back; on a phone a page with 52px rows, which ⋯ opens and which has the chat's actions at its foot. Always there: Agents, Goals, History, Notes, Time and cost; every other row joins in its own place once it has something. No Context row: the ring in the message box has the whole readout.
- The chips over the message box are Steps, Changes and pull requests, and, last and only while a monitor runs, Watching, as in the manager's chat (owner, 2026-12-30; it was a row of Details alone). On a phone the chips step aside for an open question or request, except while a monitor runs.
- Changes, a linked file and an agent's page open on the Mac as pages over the content, with Back at the left and the title bar and the main menu in sight (they were full-screen windows with a ✕).
- The terminal is a drawer under the open chat, 240px high, not across the window; on another page it stands at the window's foot. The browser and the terminal open from ⋯.
- An agent has one colour everywhere in a chat: its card, its page, its lane in Time and cost.
- Usage (replaces Step 10's layout): the four figures carry no sparkline, lines added and removed stand under Pull requests, whose chart switches to them, the running total is "Total", and Replies and tokens, How chats ended, Tools and connections and Geniro's own requests are rows that each state a figure and open a page of their own. A phone lists Where it went as name, amount and bar; a press opens the rest of a row.
- First run (replaces Step 12's onboarding frame and the whole of Step 12b's structure): four steps (three until 2026-12-30), Connect an agent app, Connect your code, Bring your work in, Where do you want to start; accounts open inside an app's row, and Later stands on every step. The settings it no longer asks keep their defaults. The tour is **Look around Geniro**, in Help and as the last step's fourth choice; the setup opens again from Settings → General.
- Pairing: "Connect to your Mac", six boxes in two groups of three over one field, Connect right under them, both in view with the keyboard up.
- Faults: one screen for a failed start, a Mac that does not answer and a broken page (what happened, what is safe, one button, Copy details); a broken page leaves the navigation in place.
- Updates: "Restart to update" opens a card with Restart now and Later. What's new is a centred 500px dialog, on the Mac and on a paired phone (owner, 2026-12-29): every highlight of every stable release since the last one seen, newest first, each with its 16:10 picture and its whole text, a version and date line over each release when there are several, nothing folded; "All N changes" and Got it stay at its foot. A release without highlights is listed, five short lines at most, only when none of the others has any. (It was one highlight, and before that 680px with every kind listed.) After a crash the stopped chats stand ticked at once.
- Hint text: `#686868` light, `#929292` dark, for 4.5:1 on every surface; the mocks draw `#6e6e6e` and `#8f8f8f`.

Card GEN-363. The redesign is agreed screen by screen with the user, then implemented in one go after the last screen. This file is the running record: what was shown, what was decided, what the implementation must do. **Repository copy:** start from `README.md`. `references.md` labels every reference screenshot under `shots/`; rejected and alternative drawings, and the screenshots of the app before the redesign (`shots/current*`), are not in the repository. The section "Open questions resolved" near the end overrides earlier steps where they disagree.

- Mock pages: `step-<n>-*.html` in this folder (self-contained; pictures in `shots/`).
- Current-state screenshots (main at e25b998b5, 2026-11-29): `shots/current/` (`d-*` desktop 1440x920, `m-*` phone 390 wide, `user-phone.png` the user's own phone screenshot).
- Mock generator source: `build/step0.gen.js`.

## Tour

| # | Screen | Status |
| --- | --- | --- |
| 0 | Direction and shell: navigation, colour, type, density | decided 2026-11-29 (accent moved to step 1) |
| 1 | Chats: list and new chat | decided 2026-11-29 (answered on the step-2 page) |
| 2 | Chats: thread (header, transcript, statuses, shelf, composer, queue) | decided 2026-11-29 |
| 3 | Chats: cards (question, approval, plan, tasks, calls, errors, artifacts, gallery, charts) | decided 2026-11-29 |
| 4 | Chats: panels and dialogs (agents, context, timeline, changes and review, browser, terminal, search) | decided 2026-11-29 |
| 5 | Command center | decided 2026-11-29 (with a note on coloured rounded edges) |
| 6 | Teams: library, team editor, member sheet, stages, versions | decided 2026-11-29 (stage strip rejected — redrawn on the step-7 page) |
| 7 | Tasks: board, card panel, new task, autopilot | decided 2026-11-29 (intake-column caption rejected — redrawn on the step-8 page); the board and the task's place on a Mac replaced 2026-12-26 (follow-up in the step) |
| 8 | Projects: gallery and project page | decided 2026-11-29 |
| 9 | Knowledge: list and document | decided 2026-11-29 |
| 10 | Stats | decided 2026-11-29 |
| 11 | Settings: General, Fast actions, Remote access, Sharing, Memory, Knowledge, Plugins, Search, System analysis, Storage, What's new | decided 2026-11-29 |
| 12 | Service screens: onboarding, updates, notifications, alert strips | decided 2026-11-29 (two notes: composer drawing, more colour) |
| 13 | Design-system sheet (tokens, buttons, fields, menus, dialogs, chips) and the final spec | decided 2026-11-29 — implementation started (part 0) |

Each step: current state -> proposal on desktop and phone with every element and state on synthetic data -> the user's decisions -> this file.

## Step 0 — findings in the current UI

1. The thread title is drawn twice (window title bar and thread header); on the phone that is about 110pt before the first message.
2. Three columns of chrome before content: nav rail 183px, chat list 217px, and a right strip of 10 unlabeled icons.
3. A chat row is 4 lines, so 9 chats fit a 920px window; a green "completed" on every row drowns the rows that wait on the user.
4. Every block has its own border (cards, call rows, fields); hierarchy rests on lines, not on surface tone.
5. Phone: 8 unlabeled icons in the bottom bar, and the bar stays under an open thread, taking room from the composer.
6. Phone call cards: the folder and CLI chips squeeze the call title down to "H.. N..".
7. Each page has its own content width and left edge (Teams, Projects, Knowledge, Stats, Settings start at different x), so pages jump on navigation.
8. Empty states repeat the page's primary button (two "New team" on one screen); Stats is 14 equal tiles, half of them dashes.
9. ~~Command center on the phone is a canvas with overlapping cards.~~ RETRACTED 2026-11-29: the screenshot behind this was taken with a one-call viewport override on a desktop stand, which catches the canvas between its desktop and phone layouts. It was not reproduced; by the rules the phone draws one column of project frames. Not a finding.

## Step 0 — directions shown

All three on the same scene: a running team thread (desktop 1280x800, phone list, phone thread), dark and light.

### A · Calm (recommended)
- Structure by surface tone, hairlines only between columns; warm charcoal/cream palette and the caramel accent stay.
- Desktop: 64px nav rail with icon + label, 280px chat list with 2-line rows grouped Needs you / Working / Recent, one thread header (title, status pill, cost, member avatars, 4 actions), 720px transcript column.
- Calls drawn as one "Team activity" block of rows instead of separate bordered cards.
- Shelf: project and PR chips left, Tasks / Stage / Goals / Notes readouts right, above a single composer box.
- Phone: 5 labelled tabs (Chats, Command, Tasks, Teams, More); the bar is hidden inside a thread; one header with title and a status sub-line.
- Type: Inter 13px UI / 14px messages (15px on the phone), tabular figures. Radii 6 / 8 / 10 / 12.
- Cost: lowest. Same tokens and themes; grid, density and components change. Inter must be bundled (the renderer cannot fetch fonts).

### B · Glass
- Floating translucent rail, chat list panel, header pills and composer capsule over a tinted backdrop; radii 14-26; system font.
- Phone: floating 4-tab pill plus a separate new-chat button; the other destinations behind a menu.
- Cost: highest. backdrop-filter is GPU-heavy on long transcripts; `renderer-design-system.md` forbids opening a fixed panel from under `backdrop-*` (the panel is captured and misplaced), so menu/popover primitives would need a rewrite; text contrast on glass is hand-tuned per theme.

### C · Editorial
- One merged sidebar (destinations on top, chats below); the thread as a document: serif title and agent prose, a thin activity rail, thread summary (team, tasks, stage, goals) in the right margin instead of shelf chips.
- Phone: a drawer holding destinations and chats; no bottom bar.
- Cost: medium. Two bundled fonts; transcript and cards redrawn; lower density suits long multi-call threads and the board worse.

## Step 0 — decisions (answered 2026-11-29)

Asked on the page `redesign-step-0` (read with `artifact_answers`):

| Key | Question | Options | Recommended | Decided |
| --- | --- | --- | --- | --- |
| `direction` | Base direction | A / B / C / mix | A | **A · Calm** |
| `desktop-nav` | Desktop navigation | rail (64px labelled) / merged sidebar / keep | rail | **rail** |
| `mobile-nav` | Phone navigation | tabs5 (hidden in a thread) / drawer / keep | tabs5 | **tabs5** |
| `density` | Density | compact (13/14px) / comfortable (15px) | compact | **compact** |
| `accent` | Accent colour | caramel / explore | caramel | **explore** — palettes shown in step 1 |
| `notes` | Free text | | | "Не современный, сложный, по разному выглядит на разных экранах, иногда перегружен" (about the current UI: not modern, complex, looks different on different screens, sometimes overloaded) |

## Step 1 — Chats: list and new chat (decided 2026-11-29)

Page `redesign-step-1` (file `step-1-chats-list-new-chat.html`, screenshots `shots/step-1/`, current state `shots/current-step-1/`, generator `build/step1.gen.js`). Direction A on desktop 1280x800, tablet 834x1112 and phone 390x844; five palettes, dark and light.

### Inventory of the current screen (main at 2026-11-29)

- List header: label, Search all chats (Cmd+Shift+F), Filter chats (Show: Active chats / Show all / Archived only; Last active: Any time / Today / Since yesterday / This week / Custom range), New group, Continue a session, New chat with saved configurations on hover (a separate bookmark icon on the phone).
- Groups: collapse, colour, name with inline rename, count, busy / needs-input marks, options (Rename group, Colour, auto-file by folder with Change and Remove the rule, auto-file a team, Delete group); Ungrouped; drag to reorder.
- Row: title (or "Naming this chat…"), preview, PR chip, agent or team label, status (needs more info, working, completed, failed, stopped), time, marks (not seen yet, pinned, archived), actions (Rename, Change colour, Analyze thread…, Archive / Unarchive, Delete permanently in the archive, More actions).
- "Show all N", "Load older chats", the System section (system analysis, thread and team analyses, team builder, project chat), empty states.
- Dialogs: Search all chats; Continue a session (CLI select, search, rows with folder and time, the 400-sessions note).
- New chat: heading; chips above the box (agent or team with search and Agents / Teams groups, folder with Recents, branch, project, config profile); composer (text, attach, attachments strip, model-and-settings menu in two levels: Model, Effort, Approval, Auto-compact, context window, model parameters such as Code mode; Send); fast actions bar with its editor; saved configurations (New configuration…, Manage configurations…); amber composer notice (for example a refused branch switch).

### Proposal

- Title bar: one command field "Search chats, teams, tasks… Cmd+K" replaces the list's own search button; the waiting counter stays at the right ("3 need you, Cmd+J").
- List header: title + three controls (filter, an overflow menu holding New group and Continue a session…, a new-chat split button whose arrow opens saved configurations by project).
- Row: two lines. Line 1: one status glyph, title, time (hover swaps time for Archive and a menu). Line 2: agent or team, preview, PR chip. No green "completed" text; colour only for asking, failed and unread. A chat that waits on a decision starts line 2 with one badge, the flag and its word (Decide, Check, Merge, Approve), in place of a flag among the marks, and its status glyph stays (user decision 2026-12-30).
- Search all chats (follow-up 2026-12-01, user decision: a hit reads like a row of the thread list): each hit is its thread's row with the matched words between the two lines. Line 1: status glyph, title, team and archived marks, when the words were said. The quote. Line 2: agent or team · who said it (your message / reply / reasoning), card key, PR chip. No folder path. A thread with no card, PR or team shows the agent alone, as its list row does.
- Order, variant "stable" (recommended): the user's groups and manual order stay (an earlier user decision: a waiting thread never moves itself); quick filters All / Needs you / Working sit under the header. Variant "status": sections Needs you / Working / Recent with the group as a coloured dot.
- Follow-up, 2026-12-04 (user decision): the quick filter is named **Waiting** (it was "Needs you"), like the title bar's "N threads waiting", since its count is the waiting threads and not the command center's Inbox.
- Group header: chevron, colour dot, name, count; collapsed it shows a spinner and an attention dot for what is inside; options in a hover menu.
- "Show N more" at the end of a section; System is a collapsed section pinned to the bottom of the list; the archive scope is a removable chip beside the title.
- New chat: the run setup lives in the composer's bottom row (attach, agent or team, project, folder and branch in one chip, profile, model and settings, send). A team target drops the profile and model chips and shows who receives the first message. Fast actions and saved configurations sit under the composer.
- Phone: list page with the same row, quick filters and the 5-tab bar; new chat has the composer docked at the bottom with one setup summary chip that opens a "Run setup" bottom sheet (agent or team, project, folder, branch, profile, model, approval, effort, auto-compact).
- Tablet (640-1100px): the same rail and list; composer chips wrap onto a second row.

### Page skeleton and breakpoints (answer to "looks different on different screens")

- Every page: a 46px header with the page title on the same line and the same left edge; one content width per page type.
- One list-row anatomy for chats on desktop, tablet and phone; later reused for tasks, teams, knowledge and memory rows.
- Breakpoints: phone below 640px (pages + bottom tabs), tablet 640-1100px (rail + list + content, narrower panes), desktop above.

### Palettes offered (tokens are in `build/step1.gen.js`, `cssPal`)

| Key | Surfaces | Primary | Attention ("needs you", unread) |
| --- | --- | --- | --- |
| `ink` (recommended) | pure neutral greys | near-white on dark, near-black on light | caramel, also the logo colour |
| `caramel` | warm charcoal / cream (today's) | caramel | caramel |
| `iris` | cool neutral | indigo-violet | amber |
| `azure` | neutral | blue | amber |
| `tangerine` | warm | vivid orange | orange |

Rule introduced with them: attention (`--att`) is a token of its own, separate from the primary colour (`--ac`) and from running (`--run`).

### Decisions (answered on the step-2 page, saved 2026-11-29T14:17Z)

| Key | Question | Options | Recommended | Decided |
| --- | --- | --- | --- | --- |
| `palette` | Palette | ink / caramel / iris / azure / tangerine | ink | **ink** |
| `list-order` | Order of the chat list | stable (user order + quick filters) / status (sections) | stable | **stable** |
| `setup-placement` | Run setup on the new-chat screen | inside (composer row) / above (chips, as today) | inside | replaced by `composer-setup` |
| `phone-setup` | Run setup on the phone | sheet (summary chip + bottom sheet) / chips | sheet | replaced by `composer-setup` (the same two elements, no summary sheet) |
| `start-surface` | Under the new-chat composer | both (fast actions + saved configurations) / fast | both | **both** |
| `screens-meaning` | What "different on different screens" means | pages / devices / both | — | **pages** — the pages of the app are built differently from each other; the shared page skeleton and shared row/card anatomy are the answer |
| `notes` | Free text | | | — |

### Follow-up 2026-11-29 — run setup on the new-chat screen

The user on the step-1 composer row: with everything set it is "one big line at the bottom with a pile of options: model, folder and the rest" and asked to improve it. Page `redesign-step-1-composer` (file `step-1b-new-chat-setup.html`, screenshots `shots/step-1/composer-*.png`) shows three ways to group the six controls by meaning — WHO works (agent or team, model, effort, approval, profile) and WHERE (project, folder, branch):

1. `where-above` (recommended): a quiet "in ● Project · branch" pill under the heading; the composer keeps one chip, "agent · model", opening a two-pane popover (agents and teams on the left, the chosen agent's model, effort, approval, profile and more settings on the right). The where pill opens Project / Folder / Branch rows with a second level. The pill names the project, or the folder when no project applies. A team target shows only the team and who gets the first message. The same single chip is the composer's only setup control in an open thread. Phone: the same two elements, no summary sheet.
2. `two-groups`: both chips inside the composer row, who on the left, where on the right beside Send; same popovers.
3. `summary`: one summary chip and a "Run setup" window listing nine rows.

| Key | Question | Options | Recommended | Decided |
| --- | --- | --- | --- | --- |
| `composer-setup` | How the run setup is grouped on the new-chat screen | where-above / two-groups / summary / row (the step-1 row) | where-above | **where-above** |
| `composer-notes` | Free text | | | — |

Once answered this replaces `setup-placement` and `phone-setup` above.

## Step 2 — Chats: the open thread (decided 2026-11-29)

Page `redesign-step-2` (file `step-2-chats-thread.html`, screenshots `shots/step-2/`, current state `shots/current-step-2/`, generator `build/step2.gen.js`). Desktop 1280x800, tablet 834x1112, phone 390x844 (thread, and the thread-actions sheet).

**State of the step-1 answers.** The user pressed "step 1 accepted", but `artifact_answers` returned nothing for `redesign-step-1` and `redesign-step-1-composer` (no `answers.json` on disk either). Step 2 is therefore drawn on the recommended options as PROVISIONAL defaults — palette `ink`, list order `stable`, composer setup `where-above` — and the five open step-1 questions are asked again at the top of the step-2 page (`palette`, `list-order`, `composer-setup`, `start-surface`, `screens-meaning`). They were answered on the step-2 page on 2026-11-29 (all as recommended; `screens-meaning` = pages), so the provisional defaults stand.

### Inventory of the current screen

- Window title bar repeats the thread title; the thread header shows it again with: status (completed, failed, needs more info, running, held), time since the last activity, the thread identity chip (CLI and folder), the worked clock and cost ("Worked 21s across 1 turn … Cost $0.42").
- A right strip of 11 icon buttons: Expand agents panel, Thread timeline, Search this conversation, Browser, Open a terminal in this chat's folder, Export this chat to a file, Analyze thread, Reflect now, Where the run went, Processes, Add thread notes.
- Transcript at full window width: user bubble with avatar and "time · You"; reasoning (live italic text, finished "Thought for"); tool groups ("Read 1 file", "Ran 4 commands"); agent prose; the centred turn-end line ("done · 21s · $0.42"); error block with Retry; "Latest" jump button; "Loading conversation…"; paging older rows.
- Shelf above the composer: project chip, PR chip or "PR N" with a list, task count, stage, goals / "Set goals", notes count, lead chip on a relay run, agent-published action buttons, the waiting-messages strip; a floating working-agents card above the composer.
- Composer in a thread: text, attach, the model-and-settings menu (Profile, Approval, Effort, Auto-compact, model parameters, Model), context ring, Send; while working: the queue placeholder, Stop, queue or Send now. Queue strip: rows with Send now, edit, delete, drag to reorder, the daemon's refusal sentence. "Not sent" messages with Resend. Archived chats are inert.

### Proposal

- Header (46px): title once (the window title bar holds the command field), one status pill (Running / Needs your answer / Failed / Done · when / Waiting on N commands / Archived), then at the right: where (project or folder, branch), one readout "worked · cost", member avatars with a ring on those working (opens the agents panel), four panel buttons (Changes with a count, Browser, Terminal, the side panel) and a menu holding the other seven actions plus Rename and Archive. A system chat shows its kind chip, "Open the thread", the same worked · cost readout and "New analysis" there (readout added by user decision 2026-12-18: an analysis spends money like any thread).
  - Goals in the header (user decision 2026-12-25, a deliberate departure from the line above): in a thread where a goal has a check, the header shows how many goals are proven beside the status — a shield with "3/4 proven", "3/4" alone under 640px, and in the status sub-line on the phone. A thread whose goals have no check keeps the header without it. The same count stands on the board card, as a line in the stage line's form with a green bar, and on the command center's card, as a chip after the pull request, without the word "proven" where a pull request shares the row.
- Transcript: a 720px reading column. User message as a tonal bubble with no avatar and no "You", time under it, attachments inside; "Not sent" as an outlined bubble with the reason and Resend. Agent name and role only on team runs. Reasoning and tool groups fold to one line each; an expanded tool group lists rows as verb + target + result, a command's output on demand. Turn end is a quiet left-aligned line; a failure is the one coloured block (Retry, Show details). Dividers (date, compaction, model change, load older, loading, and "The agent continued with the result of geniro.<tool>" where a late script result opened a turn, a namespace call named as the script wrote it, "sh.run") share one centred style; "Latest · N new" is a floating pill.
- One live line while a turn runs: activity + one clock (+ tokens while compacting); a held turn shows a pause glyph and what it waits on.
- Shelf: links and agent buttons (since 2026-12-30 on a line of their own over the shelf) at the left (lead, PRs, changes), counters at the right (tasks, stage, goals, notes); an empty shelf is one line with "Set goals"; the PR chip opens a list with state and checks; a message waiting from another thread is a one-line strip.
- Queue rows inside the composer card, above the field, with their summary and Pause on the shelf (user decision 2026-12-05); every row says when it will go ("sends when the turn ends", "after the first", "kept — a question card is waiting for you"), Send now, edit, delete, drag handle.
- Composer: one chip "who answers · model" (the same chip as the new-chat screen in variant `where-above`), the context ring with its figures (yellow from 70%, red from 90%, where the auto-compact hint appears; owner, 2026-12-16), and one right-hand button that names what will happen: Send, Queue (menu: Send now) beside Stop, or Stop alone. States: waiting on a question card, drag-and-drop, archived.
- The floating working-agents card is replaced by the header avatars. In a team run the shelf's status counters also carry a round Agents chip (the face of the called member who works and the live count, drawn only once a member has been called — never for the lead alone, whose work the composer already shows) whose panel lists the current runs over a fold of the finished, each opening its conversation — the old card's content, brought back by the user's decision of 2026-12-02 and limited to called members by the user's decision of 2026-12-21 (see `working-agents`).
- Phone: one header with a sub-line (status · worked · cost) and the waiting count (user's decision of 2026-12-04: the bottom tab bar stays in a thread too and steps aside only while the keyboard is up), shelf as one line holding every chip — chips that do not fit with their words fold to glyph and figure and open their data on a press, and glyphs that still do not fit scroll sideways, by a swipe on a phone under the edge fade alone, amber while a chip past it needs the user, and on the Mac under an edge arrow that scrolls on a press (user's decisions of 2026-12-23, in place of "N more") — a compact queue row, the composer docked over the tab bar; all thread actions in a sheet from the menu button.
- Tablet: with a thread open the chat list collapses into a button at the left of the header.

### Decisions (answered 2026-11-29T14:17Z)

| Key | Question | Options | Recommended | Decided |
| --- | --- | --- | --- | --- |
| `thread-header` | Thread actions | header (4 buttons + menu) / strip (the 11-icon strip) | header | **header** |
| `working-agents` | Who is working now | header (avatars with a ring) / card (floating card) | header | **header**; plus the shelf's Agents chip in a team run (user, 2026-12-02: «Раньше у нас была иконка работающих агентов в команде в чате справа снизу… его нужно вернуть»), only once a member has been called, never for the lead alone (user, 2026-12-21) |
| `tablet-list` | Chat list on a tablet with a thread open | collapse / keep | collapse | **collapse** |
| `notes` | Free text | | | — |
| `palette`, `list-order`, `composer-setup`, `start-surface`, `screens-meaning` | The open step-1 questions, asked again here | see step 1 | ink, stable, where-above, both, — | **ink, stable, where-above, both, pages** |

## Step 3 — Chats: cards in the transcript (decided 2026-11-29)

Page `redesign-step-3` (file `step-3-chats-cards.html`, screenshots `shots/step-3/`, current state `shots/current-step-3/`, generator `build/step3.gen.js`). Palette `ink` only, dark and light. Scenes: desktop (a pinned question), tablet (a team thread with an approved plan, tasks, calls with one expanded), phone (question; command approval).

### Inventory (renderer `chats/`)

Question card (`ask_user_question`: tabs per question, one / many options, own answer, attached pages, Submit / Next question / Decline, pinned "Waiting on you"), approval card (command, file edit with diff, tool call with JSON arguments, hazard notes, Approve / Allow for session / Deny, verdict), plan card (`propose_plan`), browser host card, team proposal card (`propose_team`: change list, members, stages), plugin proposal card, project-instructions change, thread question card (a relay), task list, call card (queued, working, waiting, completed, failed, stopped, held; tasks chip, CLI and instance, clock, cache badge, expanded conversation with its message box, nested calls), sub-agent block (running, completed, stopped, untracked), shell list, monitor list, workflow block, artifact block, gallery block, chart, metrics and comparison blocks, A2UI surface (`show_ui`), browser screenshot card, recommendations block, lessons block, action card and chip (message, stop, command with output), milestone row, memory tool row, team note row, notice card, error block, review message card.

### Proposal — four element types for the whole transcript

1. **Needs you** (question, approval, plan, browser host, team / plugin / project-instructions proposal): tonal card with an attention edge at the left and an attention-coloured kind icon; header "who asks what"; body states exactly what will happen (command in a code block with its folder, a diff, tool arguments as field rows with "Show raw", plan steps numbered, a change list with added / changed / removed tags); a hazard is a sentence in a danger-tinted strip; ONE filled primary button, secondary actions tonal, the refusal as quiet danger text at the right. While it waits it is pinned above the composer, and the composer shrinks to one line. Once answered it stays drawn whole, its buttons replaced by the verdict at its foot ("You approved · Saved as “release-crew” · 15:31", then the note the user typed); a question folds to its header, first question and answer; only a plain tool permission collapses to a one-line receipt ("You approved · pnpm db:migrate · 15:31"), expandable, since the tool row under it shows the same call (user decision 2026-12-02).
2. **Work** (team calls, sub-agents, background commands, monitors, task list, workflow roster): one block with a header (kind, counts) and rows split by hairlines; a row is avatars or icon, title, one muted line, chips (tasks, CLI and instance, cache), state at the right (spinner + clock, pause + clock, queued, check, cross, stop, Continue); a shut call row also states the callee's context (ring and "N / M") and spend after its clock (owner, 2026-12-02). A call row expands in place: the brief as the "Providing instructions for <callee>" block, the last messages, the "Result from <callee>" block once the call has one (owner, 2026-12-02: the input and result blocks the call card had), nested calls as rows and sub-agents as their own collapsed sub-agent blocks, a message box to the callee, figures (tools, context, cost) and "Show the whole conversation". An untracked sub-agent says "Tracking lost — may still be running" in the warning colour.
3. **Result** (page, gallery, chart, metrics, comparison, form, browser screenshot, analysis recommendations, lessons): header "icon, title, meta" with one action (Open) and a menu; content without inner frames. A page card shows a preview, its version and when it changed; a new version updates the same card. Gallery is a strip with caption and description under each picture, a failed tile in place. Metrics colour a delta by stated sentiment. Recommendations are grouped with checkboxes and one "Apply N selected".
   A member's block in a team chat states its turn's length, context (ring and "N / M") and spend in its header, and holds the whole turn: its text, tools, milestones and its question or approval cards, in order, under one frame, one avatar and one set of figures (user decision 2026-12-03). Only where something not of that turn cuts it (another member's block, a call) does the earlier part fold to its header saying it continues below (owner, 2026-12-02).
4. **Event** (milestone, memory, knowledge, team note, goal, pull request, stage, a message from another thread, notify): a quiet one-line row "icon, what happened, time", never a card.

Agent buttons are small cards saying what a press does: a message button, a stop button listing what it stops, a command button showing the command, its last exit status and a folded output; a pressed one-shot stays whole with its status line ("Pressed 15:31 · message sent"). Error and warning stay the only tinted blocks (Retry / Show details; Sign in to a CLI).

### Decisions (pending)

| Key | Question | Options | Recommended | Decided |
| --- | --- | --- | --- | --- |
| `answered-cards` | A card after the user answered | receipt (one line) / full (whole card with a verdict) | receipt | **full** (user decision 2026-12-02; a plain tool permission keeps the receipt) |
| `calls-view` | Team calls | rows (one Team activity block) / cards (a card per call) | rows | **rows**; an open row keeps the input and result blocks, a shut row its context and spend (owner, 2026-12-02) |
| `waiting-composer` | Composer while a card waits | one-line / full | one-line | **full** (owner, 2026-12-29: the message box is never put away; a card arriving changes nothing about it. A phone keeps its one line until something is typed) |
| `tool-args` | Tool arguments on an approval card | rows (field — value, raw on demand) / json | rows | **rows** |
| `event-rows` | Milestone, memory, note, goal | rows / cards | rows | **rows** |
| `notes` | Free text | | | — |

## Step 4 — Chats: panels and dialogs of a thread (decided 2026-11-29)

Page `redesign-step-4` (file `step-4-chats-panels.html`, screenshots `shots/step-4/`, current state `shots/current-step-4/`, generator `build/step4.gen.js`). Scenes: desktop with the inspector; desktop with the browser and the terminal; tablet with the inspector as an overlay (superseded 2026-12-02: the inspector is a column on a tablet too, see "Decided by the owner"); phone (the Agents page; the actions sheet).

### Inventory of the current screen

- Agents panel (right, 280px): the agent or each team member (tools, status, open a terminal for it, MCP servers), sub-agents, tasks with "Show N completed", goals, pull requests.
- Progress window: goals ring and list, tabs Timeline / Goals, filter Key steps / Everything. Notes window (private notes). Search-this-conversation window. Processes window. "Where the run went" window: seven figures, findings, the who-worked-when chart (critical path, Calls / Lanes, zoom), a detail side panel, tables by agent / model / tool, cost build-up, the most expensive turns. Analyze-thread window: agent, profile, model, effort, model parameters, auto-compact, approval, folder note, focus text.
- Popovers from the shelf: pull requests (title, repo#number, files, +/−, state), tasks.
- Browser pane (tabs, new tab, back / forward / reload, address, page menu, expand, close) and the terminal panel at the bottom (tabs, new, collapse).
- Also: context panel, changes review dialog, artifact dialog, call conversation dialog, shell output dialog, archive dialog (with Extract lessons).
- Measured problem: with the agents panel, the browser and the terminal open on a 1440px window the thread column is about 230px wide and its header overlaps itself.

### Proposal

1. **One inspector** (superseded 2026-12-27: one list without tabs, see the top of this file) at the right, 360px, five tabs: **Agents** (members as cards with state, context ring, tools / cost / turns, message / terminal / MCP actions; sub-agents; processes with memory and Stop all; a solo chat shows one agent, its sub-agents, MCP servers and processes), **Progress** (goals with a ring and Add a goal, the current stage with its bar and responsible members, the timeline with Key steps / Everything), **Changes** (pull requests with state and checks, changed files with +/−, the Review changes button, the work folder and branch), **Context** (member picker, used of window, a stacked bar by category with a legend, auto-compact and Compact now, the last compaction), **Notes** (the user's private notes, autosaved; team notes with kinds). Header avatars open Agents, the changes button opens Changes, the panel button toggles the last tab.
2. **The thread never shrinks below 560px.** When panes need room the chat list collapses first, and comes back on its own once there is room again; then the newest side pane replaces the older one. The browser is a side pane (tabs carry the colour of the agent that opened them; the address bar says who is reading); the terminal is a bottom drawer with a tab for the thread folder and one per agent. The inspector is always a column beside the thread, on a tablet too, never a sheet over it; with no room left the thread gives up width. On a phone it is a page of its own. In a narrow thread column the header keeps title, status, avatars and the panel buttons; where / worked / cost move into the menu. At 480px of header or less the avatars leave it too (the Agents tab lists who is working), the status time moves into the status tooltip, and Browser and Terminal move into the menu, checked while open (owner, 2026-12-02).
3. **Big views open as their own screen** (since 2026-12-27 as pages with Back) with one header: "Where the run went" (seven figures in one row, findings, lanes per member and "Waiting on you", the by-agent / by-model / by-tool table), Review changes (file list, diff with line comments, one primary "Send review · N comments"), an agent's page (version picker, Share, Save).
4. Search this conversation is a find bar in the thread header (Cmd+F) with the hit counter, previous / next and the result list under it; no dialog.
5. Small dialogs share one layout: Analyze thread (one "Run as" chip — the composer's who-chip — plus a focus field, instead of seven rows), Archive (one question, the Extract lessons tick, one primary), background-command output (command, state, Stop).
6. Phone: the same five tabs as one full-screen page with a scrolling tab strip; the actions sheet lists Agents, Progress, Changes, Context, Notes, Search, Where the run went, Analyze, Archive.

**Correction (user review, 2026-12-02):** the inspector has three tabs, each with its glyph — **Agents**, **Timeline** and **Notes**. Progress is named **Timeline** and keeps its overview: with goals, stages or an outcome, a summary card (goals ring, "N of M goals achieved", the counts, the stage and outcome tags), then Timeline / Goals / Stages; the events stand newest first under a heading per day, each an icon dot on one vertical rail. **Changes** left the panel for the shelf's changes chip, as before the redesign (it counts the review comments not sent yet and opens Review changes; pull requests are the shelf's pull-request chip and a Pull requests section heading the Timeline tab, with each one's outcome history; the folder is in the header). **Context** left it for the composer's ring, as before: its readout holds used of window, the stacked bar by category with its legend, auto-compact, Compact now and the last compaction. The header has no Changes button. The phone sheet lists Agents, Timeline, Changes (Review changes), Notes, Search, Where the run went, Analyze, Archive. Items 1 and 6 above read with this correction.

**Correction (user request, 2026-12-16):** pull requests left the Timeline tab for a **Pull requests** tab of their own, standing only while the thread has one; with more than three tabs the ones not shown draw their glyph alone. The Timeline lists the ten newest events, the older ones behind **Show all N events**. The phone sheet has a **Pull requests** row after Timeline while the thread has one.

**Correction to step 2:** the phone actions sheet drawn in step 2 listed Browser and Terminal. A paired device can open neither (every browser channel is `denyRemotely`; the terminal belongs to the Mac), so the sheet does not list them.

### Decisions (pending)

| Key | Question | Options | Recommended | Decided |
| --- | --- | --- | --- | --- |
| `inspector` | Extra screens of a thread | tabs (one inspector, five tabs) / separate (panel + windows, as today) | tabs | **tabs** |
| `pane-rule` | When panes run out of room | protect (thread keeps 560px) / squeeze | protect | **protect** |
| `thread-search` | Search in a thread | bar (find bar in the header) / dialog | bar | **bar** |
| `analyze-setup` | Analysis setup | chip (one "Run as" chip + focus) / rows (seven fields) | chip | **chip** |
| `processes` | Processes | agents-tab (a section of Agents) / dialog | agents-tab | **agents-tab** |
| `notes` | Free text | | | — |

## Step 5 — Command center (decided 2026-11-29)

Page `redesign-step-5` (file `step-5-command-center.html`, screenshots `shots/step-5/`, current state `shots/current-step-5/`, generator `build/step5.gen.js`). Scenes: desktop canvas overview; desktop with a thread card opened in place and the manager window; tablet with the Needs-you gallery; phone column; phone manager chat.

### Kept as the user decided earlier (`ui-chats-layout.md`)

The page is always the graph (no second view, no view switch); one block per project and one wire from the manager to each block; a thread card opens in place and any number may be open; the manager's chat is a floating window opened from the bottom-right button (with the notices count) beside the working-threads tile; "Needs you" opens a gallery that slides like one of pictures: the card in view in the middle, the cards before and after it peeking in dimmed at the sides, each card as tall as what it holds, no position dots (owner, 2026-12-02, reversing 2026-11-30's "no neighbours": "I see a lot of empty space left and right and don't see the next cards"); its title row splits the count by kind, each with an icon; the working-threads tile points the canvas at a thread without opening it, and has no Open in window; wires lie under every block and card; a block whose card opens keeps its place and what is around it moves; a project's threads past the node cap are behind Show N more / Show fewer; the timeline is one right-hand panel without filters; nothing loops except the stepped spinner; cards are ordered by attention inside a block (blocked, question, working, quiet, inactive, done) unless the user set an order; drag of cards and blocks, drop slots, Reset zoom and Reset layout stay.

### Proposal (restyle in direction A, same structure)

- Header: one 46px row — title, project filter, the state counters (Blocked / Question / Working / Quiet) as a legend, "Needs you N" as an attention pill, Timeline toggle. On narrow widths the legend collapses to dots with figures.
- Follow-up, 2026-12-03 (user decision): the header button is named **Inbox** (it was "Needs you N"), and the title bar's pill reads "N threads waiting"; both wear one attention chip look.
- Canvas: a quiet dot grid; solid 1px wires with square elbows.
- Manager node: icon tile, name, state chip, one line "CLI · activity · N threads".
- Project block: a tonal panel with the project colour as a dot in its header and a 2px line along its top edge (replaces the dashed coloured frame); header says "N threads · M working"; "Show N more" under the cap.
- Thread card: the chat list's status glyph at the left, a two-line title, one chip line (state, board card, pull request, workplace, agent or team; those that do not fit are left out whole from the end, and a state too long to share the line with the board card is shortened so the card's key stays whole), a two-line preview, a footer with the time; Show chat / Archive / Open in Chats appear on hover (always visible on touch); "Answer" on a question card and "Archive" on a done card are always visible. Blocked cards are danger-tinted, question cards carry the attention edge, inactive cards are dimmed (opacity .55); a done card keeps full strength, as the step-5 reference draws it, since its Archive is the next step.
- A card opened in place: the thread head with collapse / archive / Open in Chats, the thread's chat, a one-line composer and the resize grip — no inner tool strip; panels and tools are reached through Open in Chats.
- Manager window: head with state and minimise / maximise / close; the chat in the thread layout; a thread's relayed question as a "needs you" card whose head holds its messages and the way into the chat as icons, and, once settled, as two lines: the chat's name with what came of it, then the question or the answer (user, 2026-12-30); every other event of a chat in the feed — replied, finished earlier, failed, hidden, archived, answered for you, its answer to a Reply — drawn as the same card, 60px and 10px apart, glyph, name, what happened, one line, time, the way in and the fold each in one place (user, 2027-01-02, over joining neighbours into one block); the chat's answer to a Reply keeps its status, board card and pull request beside its presses, over them where the row is too narrow; the composer of an ordinary chat (owner, 2027-01-01; it was one line).
- Needs-you gallery thread cards (finished, needs decision, failed) follow the Inbox card anatomy the owner approved on 2026-12-05 (plan page `plan-mobile-inbox-card-redesign`), replacing the step-3 anatomy for them: a status line (kind glyph and word in its hue, agent or team, project dot and name, age), the title on up to two lines, What happened, Needs your decision (or No action needed from you), one 56px button per published page with its kind and a Main tag, the full report folded to three lines, and an action block — one full-width 44px primary chosen by the kind, a row of labelled buttons of equal width under it, the action that puts the card away apart and quiet; a question or approval keeps its own answer UI under the same status line. The other gallery cards (waiting review of lessons / memory / knowledge, Settings notice) use the step-3 card anatomy with one primary action. Owner, 2026-11-30, over the drawings: one tidy title row (kind icon, thread title, pull request / board card / project chips); long text folded with Show more; long links shortened to their host and last part; attachments as rows with icons; the thread's message as plain text under the title, not a quote; the actions in a footer bar under a hairline, in one order on every kind — primary, then the others, then the one that declines or puts away pushed to the right end, then the age (owner, 2026-12-02, replacing the centred large buttons and the centred age line); round previous / next arrows at the gallery's sides over the neighbours and a quiet "n of N" under it (owner, 2026-12-02); ← / → move between cards. The same one card on the desktop, the tablet and the phone.
- Timeline rows are the step-3 event rows (time, icon, thread, what happened) with Reply on a waiting question and Archive on a finished thread.
- Phone: one column — header with the Needs-you pill and the timeline button, a filter and legend row, the manager node, project blocks with full-width cards (actions always visible), the chat button above the tab bar; the manager chat as a layer down to the tab bar, the gallery as a full-screen layer.

### Decisions (pending)

| Key | Question | Options | Recommended | Decided |
| --- | --- | --- | --- | --- |
| `cc-view` | Main view of the page | canvas (stays, earlier decision) / explore (show a variant without the canvas) | canvas | **canvas** |
| `cc-block` | Project block | panel (tonal, coloured top line and dot) / dashed (coloured dashed frame) | panel | **panel** — but without the coloured line that follows the rounded corners (see the note) |
| `cc-actions` | Actions on a thread card | hover (always on touch) / always | hover | **hover** |
| `cc-open-card` | A card opened in place | chat (chat and composer only) / tools (inner tool strip) | chat | **chat** |
| `cc-counters` | State counters | header (one row) / row (second row) | header | **header** |
| `notes` | Free text | | | — |

**User note on step 5 (2026-11-29):** "не нравятся цветные закруглённые бордюры, то что они закруглены" — the user dislikes coloured borders that bend around a rounded corner. That is two things drawn so far: the attention edge of a "needs you" card (an inset left line following the card radius; steps 3–5) and the project colour line along the top of a project block (step 5).

**Rule adopted for the whole redesign:** a coloured accent never follows a rounded corner. Attention on a card is a short straight bar inset from the corners (or the kind icon alone); a project's colour is the dot in the block header, with no coloured edge on the panel. The corrected drawings are shown on the step-6 page for confirmation.

## Step 6 — Teams (decided 2026-11-29)

Page `redesign-step-6` (file `step-6-teams.html`, screenshots `shots/step-6/`, current state `shots/current-step-6/`, generator `build/step6.gen.js`). Scenes: desktop library; desktop team page with a member open; tablet Statistics tab; phone library, team page, member, stage editor, Statistics.

### Correction shown for confirmation (the step-5 note)

- Attention on a "needs you" card: variant A — a 3px straight bar at the left, inset 11px from the top and bottom so it never meets a rounded corner, square ends; variant B — no bar, the kind icon and the header title carry the attention colour.
- Command-center question card uses the same bar; a project block keeps only the colour dot in its header (the coloured top line is removed).

### Current inventory (stand on fresh main)

- Library: title with count and a line of help text, Import, New team; a card per team (member portrait stack, name with a health dot, description, "N members · N stages", updated time, delete on hover, "⚠ N").
- Team page: "← Teams", Change with chat, the ⋯ menu (Export…, Edit name and description, Versions…, Analyze & improve…, Delete team); hero (portrait stack, name, "⚠ N needs setup" pill, figures members / stages | runs / spent / worked); underlined tabs Team / Memory / Statistics; a status bar along the bottom of the window ("3 members · 0 stages … Up to date").
- Team tab: Members as large cards (avatar with a status dot, name, first-message mark, role, CLI and model chips, a problems badge) plus a dashed "Add member" tile; Stages (Add stages, the entry card "First message → member", the stage journey, the lead mode once stages exist); Team instructions (blocks with an audience, Add instruction block); Instruction size per member; Fresh session; Used by.
- Member sheet (460px beside the page, full screen on a phone): a pinned needs-setup banner with its fix button, the avatar and name, then seven groups in one scroll — Performance, Identity (character), Role & instructions (with the size breakdown), Model (agent, profile, approval, model, effort, auto-compact, code mode), Tools & MCP (servers, Loads All / Only picked), Pool, Remove member.
- Stages dialog: the ordered stage list ("N of 20"), one stage's editor (Title, How to work, Goal with the required-goals switch, Responsible in order, Next stages, Delete stage), Preview graph, Cancel / Done.
- Memory tab: search, Lessons Inherit / On / Off, New memory, the list or an empty state. (Redrawn 2026-12-02: see "Open questions resolved".)
- Statistics tab: seven equal tiles (Runs, Cost, Turns, Worked time, Outcomes, Goals achieved, Hand-offs), By member, How each member works, Calls between members, Tools and MCP servers, Stages.
- Versions dialog: a summary strip, one card per version (number, hash, dates, runs, average cost, +N −M), the diff against the previous version on press, Restore behind a confirm.
- Edit team dialog: name, description, agents working at once (switch and stepper). Delete confirm: what happens to the team's memories, and whose overrides go with it.

### Kept as the user decided earlier (`ui-teams.md`)

A team is never a canvas; the page is library → team page with Team / Memory / Statistics; one "Change with chat" in the header changes the whole team (the builder chat opens on the Chats screen, autosave pauses while its agent works); project overrides live on the project's page and the team page shows only "Used by"; the lead mode (One lead / Relay) shows only once there are stages; with no stages the section is one row naming the first-message member; autosave quotes the loaded hash, a `TEAM_CHANGED` refusal holds autosave and offers Reload; the last member cannot be removed; every figure is the daemon's reading.

### Proposal (direction A, the shared page skeleton)

- Library: the 46px header (title, count, Import, New team as the one primary button); a three-column grid of cards — portrait stack, the "N needs setup" pill, name, a two-line description, one meta line (members · stages · runs), the project whose default it is as a chip with its colour dot, the updated time; the ⋯ menu appears on hover. The help line moves into the empty state, which carries the only New team button.
- Team page header: a crumb "Teams › name", the save state beside it (Saved / Saving… / "The builder chat is changing this team" with Open chat / "Changed elsewhere · not saved" with Reload), Change with chat, the ⋯ menu. The bottom status bar is removed.
- Summary strip instead of the hero: the portrait stack, the figures in one line (members, stages, runs, spent, worked, default for a project) and the needs-setup pill; the name is not repeated under the header. Pressing the pill lists each problem with its member and the button that fixes it.
- Tabs Team / Memory N / Statistics as the shared segmented tabs.
- Members: rows of one block — avatar, name, marks (first message, pool of N, the problem), the role line, and at the right the CLI and model and the member's instruction size; "Add member" is a quiet button in the section header. The section header also totals the team's instruction size.
- Member sheet (420px beside the page; full screen on a phone): head with avatar, name, "CLI · model · role", the ⋯ menu (Change picture…, Remove member) and close; the pinned problem banner with its fix; four tabs — Role (name, character, role "other members see this", instructions "only <name> sees this", the size bar with its legend), Model (the same rows as the new-chat "who · model" chip, then Pool), Tools (Loads, server rows with switches, a server's problem and fix on its own row, Add server / Edit JSON), Results (six figures with per-run values, Changes and their effect, Analysis marks).
- Stages: a strip — the entry node "First message → member", then numbered stage nodes with their responsible members, "+N more" at the end; the lead mode as a segmented control in the section header; Edit stages opens the dialog (removed 2026-12-02: a stage row and Add stage open it — see "Open questions resolved"). The dialog keeps its two panes (ordered list with drag and "N of 20"; one stage's fields) with the lead mode, Preview graph, Cancel and Done in the bottom row. Phone: a full-screen layer with the stages as a chip strip on top and one stage on screen.
- Team instructions: collapsed blocks as rows (title, first line, audience, size); an opened block shows title, audience picks, text, "~N tokens · carried by N members", Delete block. Instruction size per member as one stacked bar each with a shared legend; Fresh session rows say an unmeasured part in words. "Used by" as rows opening the project.
- Memory tab: search, the Lessons control and New memory in one row; entries as rows (title, text, source chat · date · author); an empty state. (Redrawn 2026-12-02 as two groups: see "Open questions resolved".)
- Statistics tab: four leading figures (Runs, Cost, Worked, Outcomes with a done / partial / failed bar) and one line of secondary figures (turns, goals achieved, hand-offs); By member with a share-of-cost bar; How each member works with marks; Calls between members and Tools and MCP servers side by side; Stages. Phone: figures 2 × 2 and members as rows.
- Versions: one dialog with the version list at the left (number, hash, date, runs, average cost, +N −M) and, at the right, what the selected version changed from the previous one in words, with Restore.
- Dialogs (Edit team, Delete team) use the shared dialog anatomy; destructive actions are text-red buttons.

### Decisions

| Key | Question | Options | Recommended | Decided |
| --- | --- | --- | --- | --- |
| `accent-mark` | Attention mark on a "needs you" card (the correction) | bar (short straight bar) / none (icon and title colour only) / other (show more variants) | bar | **bar** |
| `tm-library` | Team library | cards (with the member portrait) / rows (like the chat list) | cards | **cards** |
| `tm-members` | Members on the team page | rows (one block) / cards (as now) | rows | **rows** |
| `tm-sheet` | Member sheet | tabs (Role · Model · Tools · Results) / scroll (as now) | tabs | **tabs** (overridden 2026-12-17: one scroll with a jump row — see "Open questions resolved") |
| `tm-save` | Save state | header (beside the name) / bar (bottom status bar, as now) | header | **header** |
| `tm-stats` | Statistics | hier (four leading figures and a secondary line) / tiles (seven equal tiles, as now) | hier | **hier** |
| `tm-versions` | Versions | split (list and diff side by side) / cards (diff on press, as now) | split | **split** |
| `notes` | Free text | | | see below |

**User note on step 6 (2026-11-29):** "не нравится как выглядят стейджи" — with a photo of the stage strip specimen (boxed nodes joined by arrows, "+3 more" at the end). The strip is rejected; what exactly is wrong was not said. Two redrawn variants (rows of one block; a stepper line without boxes) are shown on the step-7 page as decision `stages-view`.

**Rule adopted for the whole redesign (user, 2026-11-29): smooth, nothing jumps.** "нам важно, чтобы всё было плавно и нигде ничего не прыгало".

1. No layout shift. Anything that appears later (a count, a status mark, hover actions, a save state, a banner, a loaded figure) has its space reserved or is drawn over the layout; content never moves under the pointer. One exception (user decision 2026-12-21, as the approved reference `shots/step-12/p-not-connected.png` draws it): the connection strip ("Geniro isn't responding. Your chats are safe.") stays in the flow above the page and pushes it down by its own height while it shows, so a centred column moves by half of it (16 px under the 32 px strip); an overlay was rejected because it covered the header's buttons, and a space reserved for an error that is rare would leave a blank band in every window.
2. A change of state is a 120–200 ms transition of opacity or position, never an instant change of size; panels (inspector, member sheet, task panel, dialogs) slide or fade in 180–220 ms ease-out; a list that reorders moves its rows; a board card that changes column travels there.
3. Loading draws a skeleton of the final size; a refresh keeps the old content until the new one is ready (no flash of an empty state, no spinner replacing content).
4. Figures use tabular numerals in fixed-width slots, so a ticking clock or cost does not shake its row.
5. Scroll position survives every update; streamed text grows downward without moving what is above it.
6. Fixed geometry where it matters: 46px headers, fixed-width board columns, fixed row heights for one-line rows.
7. `prefers-reduced-motion` turns travel into a short fade.
8. Nothing loops except the working spinner (earlier decision), and a clickable card's hover is a background tint only (`renderer-components.md`).

These go into the design-system step as motion tokens (durations, easing) and into the implementation as acceptance checks per screen.

Implementation note found while drawing: single-letter helper classes collide (an avatar keyed `k` picked up the card class `.k`, `r` picked up row-right rules). In the app this cannot happen (Tailwind utilities), but the mock generator now prefixes avatar keys (`ak-*`).

## Step 7 — Tasks (decided 2026-11-29)

Page `redesign-step-7` (file `step-7-tasks.html`, screenshots `shots/step-7/`, current state `shots/current-step-7/`, generator `build/step7.gen.js`). Scenes: desktop project board; desktop with a task open on its Result tab; tablet with the New task dialog; phone board (one column), task Result, task Task, new task.

### Corrections shown for confirmation

- **Team stages** (rejected strip, step-6 note): variant A — rows of one block like Members (number, title, responsible members, the goal's first line, where it goes next; the entry row "First message → member" on top); variant B — a stepper line (numbered dots on one thin line, title and responsible members under each, no boxes or arrows). Decision `stages-view`.
- **Smooth, nothing jumps**: the rule's list in the user's language, plus two live demos on the page (hover actions fading into a reserved slot; a panel sliding over a board whose columns keep their width). Decision `motion-level`.

### Current inventory (stand on fresh main, a project and nine cards created through the stand's API)

- Header: project picker (All projects, each project with its folder, New project…; Open project page), then per project "No agent ▾" (Run settings popover: what every task runs as unless the task says otherwise — agent or team and its model parameters), "Autopilot off ▾" (popover: the switch with its unattended-run warning, Intake column, Runs at once, the list of tasks that cannot start with the daemon's reason; the paused states "Autopilot stopped" with Start it again and "Autopilot waits · time" with Start it now), an "N running" readout shown only while something runs, Labels (Label instructions dialog: label, Applies to, Instructions), New task. On the every-project board a paused autopilot shows one named chip per project.
- Columns: Backlog, To do, In progress, In review, Done, Failed — each a framed column with icon, name, count and "+", "Drop here", "N of N tasks shown" / "Load N more", the intake note, "This task cannot start" marks.
- Card (framed, about 150px tall): identifier, title, one line of description, bordered chips (project on the every-project board, priority glyph, labels with +N, due with an overdue tint, pull request, branch), the stage line or "Stages done", the working mark or the wait mark, "Created <date>". The selected card carries an accent-coloured rounded ring.
- Task panel (resizable side panel or a popup): identifier, Run task / Follow the agent / Open the thread, delete, popup toggle, close; editable title; "Created · updated"; PROPERTIES (Project, Status, Priority, Due, Labels, Files); RUN CONFIGURATION (Agent with model parameters inherited from the project, Folder with a PROJECT tag); DESCRIPTION (markdown, paste a screenshot or file); Pull requests; Report (or Failed, in the destructive tone, also when no report was left); Follow up (withheld while the agent works).
- New task dialog: title, the same PROPERTIES and RUN CONFIGURATION rows, DESCRIPTION, Cancel / Add task. Run task dialog: identifier and title, "Starts a thread for this task, on the card's own brief", an optional note, Cancel / Run task. Delete confirm. New project dialog (Name, Default folder, Default agent or team). Empty state "No projects yet".

### Kept

Six statuses and six columns; drag and the keyboard moves (Alt + arrows); the project picker in the header with the runner, the autopilot and the running readout beside it; the task opens beside the board or in a popup; the report and pull requests live on the card (the follow-up field was dropped on 2026-12-02, see the follow-up below); the autopilot states its own reasons in words (cannot start, stopped itself, waits on the usage limit) and keeps the unattended-run warning; optimistic card edits and the staged files of New task are behaviour, not drawn.

### Proposal (direction A, the shared page skeleton)

- Header (46px): the project name as the picker, then quiet chips — who runs (team avatars and name), "Autopilot · <intake column>", "N running" — and at the right Labels and the primary New task. Attention states of a chip (autopilot stopped, nobody chosen to run) use the attention text colour, no border.
- Board: frameless columns of a fixed 236px (the board scrolls sideways; a fade marks the cut); column head — status glyph, name, count, a quiet "+"; the intake note as one quiet line under the head; "Drop here" as a neutral outlined slot; "Load 20 more" as a quiet button.
- Card (about 96–120px): a tonal surface without a border. Row 1 — identifier (mono) and, at the right, one state mark (Working with the spinner / Question for you / Report ready / Can't start / Merged / Failed). Title up to two lines. An optional stage line (name, a thin bar, n/total). One meta row without chip borders — a three-bar priority glyph (urgent as a red alert glyph), labels as a colour dot and name, due (overdue in the danger text colour), the pull request number. Footer — who runs (team avatars or the agent) and a relative time. States: at rest, overdue and cannot start, working, question (the straight inset attention bar), report ready, all stages done, merged, failed (danger-tinted surface), selected (a tone and a neutral 1px ring — never the accent), on the every-project board (project dot and name beside the identifier), long title with many labels, dragging with its slot.
- Task panel (420px, the member-sheet anatomy; a popup from its menu): head — identifier, the status as a picker chip, the main action (Run task / Follow the agent / Open thread), the ⋯ menu (Open in a popup, Delete task), close; title; one line of facts (who · worked · cost, or created · updated); two tabs. **Task** — Description, the properties block (Priority, Due, Labels, Files), "Runs as" (agent or team and folder, saying whether it comes from the project or the task). **Result** — Pull requests rows, the Report (or the Failed block); while the agent works it shows a working banner and the current stage. Superseded on 2026-12-02 (follow-up below): no follow-up field, and the panel always opens on Task.
- New task: a composer-like dialog — title, description, then one row of property chips (status, priority, due, labels, attach) and a "Runs as <team> in <folder> · from the project" line; the project named in the footer beside Cancel / Add task. Full screen on a phone.
- Run task: who, where ("its own worktree") and the optional note. Delete confirm says what stays (the thread in Chats).
- Popovers: project picker (colour dot, folder, Open project page, New project…); Runs as; Autopilot on (warning line, Intake column, Runs at once, the cannot-start list with a fixing button), stopped and waiting variants with the daemon's wording and one button.
- Label instructions: rows (label, first line, scope) and the editor in the same dialog.
- Empty and loading: "No projects yet" with the one primary button; a new project's board keeps its columns and one hint; loading draws skeleton cards of the final size.
- Phone: one column at a time with the statuses as a chip strip (counts included), a status line (running, autopilot), full-width cards, the tab bar; the task as a full-screen page with the same two tabs, Run task as a full-width button docked at the bottom.
- Tablet: the board with three columns in view; the task panel as a 404px overlay; dialogs centred.

### Decisions

| Key | Question | Options | Recommended | Decided |
| --- | --- | --- | --- | --- |
| `stages-view` | Team stages on the team page (the correction) | rows (one block) / stepper (a line of steps) / other | rows | **rows** |
| `motion-level` | Motion | calm (short transitions as in the demos) / none (no animation at all) | calm | **calm** |
| `tk-card` | Task card | compact (title, one meta row, who and when) / desc (with the description line, as now) | compact | **compact** |
| `tk-panel` | Task panel | tabs (Task and Result) / scroll (one scroll, as now) | tabs | **tabs** |
| `tk-panel-place` | Where a task opens | beside (the board narrows, columns keep their width; as now) / over (the panel covers the board) | beside | **beside** |
| `tk-new` | New task | composer (title and text, properties as chips) / form (rows, as now) | composer | **composer** |
| `tk-phone` | The board on a phone | one (one column, statuses as chips) / scroll (all columns, sideways) | one | **one** |
| `notes` | Free text | | | see below |

**User note on step 7 (2026-11-29):** "давай эту надпись как-то по-другому сделаем" — with a photo of the intake column head and the caption line under it ("Autopilot starts tasks here"). The caption line is rejected (it also pushed that column's first card lower than its neighbours). Redrawn on the step-8 page as decision `intake-mark`: a mark inside the column head row, so every column head keeps one height.

### Follow-up 2026-12-02 — the Tasks page, reviewed on the stand (user decisions)

- **New task** stands in the header on every board, the every-project board included; there the dialog's first chip picks the project (the first project until a pick). Every column head keeps its "+", which preselects that column.
- A card's footer says which time it shows: "Created 18h ago" (the panel's own wording; "on Nov 20" once a week old), the exact moment in its tooltip. The meta row is drawn only when it holds something, so a bare card has no gap under its title.
- The task panel has no follow-up field: Open thread / Follow the agent is where to write to the agent. The panel always opens on **Task**; the **Result** tab carries the work's state mark (the working spinner, the done check, the failed mark).
- **Delete task** is offered while an agent works too; the confirm then says the agent is stopped first (the card's worktree goes with it) and its button is "Stop the agent and delete".
- Pull requests on the Result tab are the chat panel's own link rows, with no filled block around them.
- The autopilot popover says who runs the project's cards ("Runs as") and links to the project's Settings tab to change it.
- Every dropdown stays inside the window: it keeps its side when it fits, flips to the side with more room, and otherwise scrolls within the room it has.

### Follow-up 2026-12-03 — the card's description (user decision)

- A board card shows the first two lines of its description under its title, as plain text, muted and clamped to two lines; a card with no description, or one holding only pictures, has no such line and no gap. This supersedes `tk-card` = compact's "no description line": a card with only its key, its title and "Created …" left most of its face empty.
- A card's facts (priority, blockers, labels, due date, pull request, branch, files), who runs it and "Created …" share one footer row: the facts and the runner on the left, the age at the right edge, the row wrapping when a card holds a lot. The separate meta row above the footer is gone.

### Follow-up 2026-12-26 — a list-first board of one project (user decision)

The owner asked for a board close to Linear and picked its layout (option C) out of three drawn. This screen is built to that decision, so step 7 is no longer its reference where the two differ:

- **One project, never all.** (Replaced 2026-12-28.) The every-project board is gone, with its named chips of stopped autopilots and the project chip of New task. A 216px column on the left lists the projects, marks the ones where something waits and the ones whose autopilot stopped, and holds the open project's epics.
- **A list first.** The board opens as a list grouped by status on the All tasks view (user decision 2026-12-30; before that, Active); the columns are the other layout, under Display. A Failed column or group appears only when it holds something. Views are tabs in the header, a filter can be saved as one, and the header holds Autopilot, Filter, Display and New.
- **A task is a page on a Mac** (replaces `tk-panel` and `tk-panel-place`): text and result on the left, properties on the right, arrows to its neighbours. The popup stays.
- **A type for every task, epics, and Canceled** are new. An epic has a page of its own: its plan to approve, its conditions, its tasks by step.
- **A row says one thing**: the Inbox's own word, a dot for a finished thread nobody opened, the working clock, a lock or Can't start. The card's description lines, age, branch, stage line and proven goals moved to the task's page.
- **Phone**: statuses are groups of one list instead of the chip strip (replaces `tk-phone`), and the line under the header is gone. (Since 2026-12-31 the list is one of two views, below.)
- Labels and Label instructions became one Types and labels dialog, under Display. The runner's chip left the header for the project's page.

Still the reference: a task full screen on a phone with its Task and Result tabs, the New task composer, the Autopilot popover's content and states, Run task (redrawn on 2026-12-30, below), and the theme's colours and sizes.

### Follow-up 2026-12-28 — a menu for each section and every project in one list (user decision)

(The column was replaced on 2026-12-29 by rows of the main menu, below.) The owner picked the section's own column out of two drawn, "like Settings". It replaces "One project, never all" and the column of projects of 2026-12-26.

- **Menu:** 184px beside the rail, rows of 30 with an icon, no title. It can be put away for Tasks and for Agents separately; the page's header then starts with the button that brings it back.
- **Every project in one list.** The project is a label on the row and one button in the header, shared by Tasks, Initiatives and Scheduled. The order is by priority. Saved filters, the manual order and the autopilot's button belong to one project and show once it is picked; a stopped autopilot shows always.
- **Back:** a task, an initiative, a schedule, a document and a team lead back to the list they were opened from, with its filter.

### Follow-up 2026-12-29 — the main menu holds the pages of a section

The owner asked for the submenus of the left column to stand under the items of the main menu, opened and closed there, and picked the wide menu out of two drawn (the other kept an 84px strip and put small tiles under the open section). It replaces the column of 2026-12-28 for Tasks and Agents and the 64px rail as the only form of the menu. Reference: `shots/step-7/menu-*.png`.

What the owner decided:

- **Menu:** 208px, rows of 30, the section's first page is the section's own row, its other pages stand 12px in. A chevron at the right edge opens and folds a section; a press on the name goes there and folds nothing. Tasks and Agents start open. What the owner folded stays folded, over links into the section and restarts, and still shows the row of the page on show.
- **From the rail the whole menu opens over the page** (chosen out of three drawn; a panel with one section's pages beside its tile was shown and rejected). It covers the rail and the page's edge and moves nothing. It can still be kept open beside the page.
- **Settings keeps its own column** (owner, verbatim: "We dont need this submenu for serrings - keep sidebar there"), with its groups, search and hide button, and no rows in the menu.
- **Coming back to a section** through the menu opens the page as it was left: the open project, schedule or document, and Connections still narrowed to the project picked there. A press on the section or row on show goes to its list, a link goes where it says, and what was deleted meanwhile gives way to the list. For the session alone; a phone's tabs are as before.

The team's defaults, which the owner was told about and has not decided:

- **Width:** the menu stands open beside the page from a 1200px window up, in Chats too, and starts as the 64px rail below that. The choice is remembered for each of the two apart.
- **Button:** after the logo in the window strip, over the menu's right edge (2027-01-01, below), and at the foot of the menu in a browser. It keeps the menu open or folds it at either width.
- **⌘B** hides the page's own column in Chats and Settings, as before, and folds the menu everywhere else.
- **Settings** stands at the foot of the menu.
- **Mouse** (owner, 2026-12-30, replacing opening on a mouse at rest): a mouse opens nothing over the page; it lights a tile and a press goes to its section. The menu over the page closes on Esc, on a press outside or on a resize.
- **Touch and keyboard:** a tap opens it and a tap on a row goes there; → on a tile opens it for the keyboard.
- **Counts** stand once: on the page's row, and on a folded section for what it hides.
- **Keyboard:** Tab walks every row, Enter and Space press, → opens a section, ← folds it, and ← on a page goes to its section.
- **Tabs in the header** (owner, 2026-12-30): every page of Tasks and Agents also draws its section's pages as tabs under its header, at every width and whether the menu is folded or not. A task's, an initiative's, a schedule's, a team's or a document's page keeps its breadcrumb and has no tabs.

### Follow-up 2027-01-01 — the logo stands over the menu (user decision)

The owner asked for the logo out of the menu, always in sight, and the menu's button moved; picked the window strip out of two drawn (the other put the button at the menu's foot).

- **Mac:** the logo stands in the window strip right after the window buttons, and the menu's button beside it, over the menu's right edge. Every page shows it, with the menu open or folded; full screen moves it to the strip's left edge. It is no button: the strip stays the window's drag handle, and the button keeps ⌘B.
- **Browser and tablet from 640px** (no strip there): the logo heads the menu, smaller over the folded rail; the button stays at the menu's foot.
- **Phone:** no logo, as before.

### Follow-up 2026-12-30 — the Run task window is one field (user decision)

The user asked for this window to look better and picked, out of two drawn, one field. Where they differ, it replaces `shots/step-7/sp-run-task.png`, which draws who, where and the note apart:

- The title, then one field. Who works and where stand inside the field's box at its foot, one line on a Mac and two on a phone: words, not controls.
- The task's key stands in the window's header beside "Run task", and the field has no label above it.
- Warnings stand inside the box, over that line. The box has one height, known as the window opens (taller for a task that works in the project folder), so nothing that arrives moves Run.
- The full path and the branch are in the tooltip of the place; the advice for a main branch is behind a "?".

### Follow-up 2026-12-31 — a phone has the board too (user decision)

The owner asked for the columns on a phone ("If I want to see by columns, I must be able to"), and picked, out of two drawn, columns side by side as on the Mac; the other showed one column under a strip of statuses. It replaces "a phone has one list" of 2026-12-26 and `tk-phone`.

- **Switching:** the button beside the filter says the view, **List** or **Board**, and opens Display, where the two stand first. The list is what a phone opens with; the choice is one for every project and All projects, kept on each device (user decision 2027-01-01).
- **Columns:** 300px each, so 390 and 360 show one and the edge of the next. A swipe goes from one to another and stops at a column; each scrolls by itself under its own head, whose **+** adds a task there. Columns are statuses whatever the list is grouped by, and that grouping is kept for the list.
- **The column on screen stays** when a change made elsewhere adds or removes one beside it. A board opens at the column last seen in the project, else at the first one with tasks in the order of the list.
- **Card:** the Mac's, in a phone's sizes: the status stands in the corner as a press of its own, the day it was created ends the line of its labels. An initiative has no such press, its status being its plan's.
- **Moving a task:** hold a card and carry it, or press its status. A held card turns the board at the window's side; in the manual order it takes the place it is dropped at, as on the Mac. It is drawn over the whole page, and let go outside the board it goes back. A notice says where the task went and offers **Undo**, also after a change of order inside one column (user decision: a finger keeps that change, as on the Mac), which restores its place in the project's queue in any order.
- **Gestures:** a finger that moves at once scrolls or swipes, one that rests first carries, and a touch that starts at the window's edge is the system's Back.
- **Back:** neither the view nor the column is a step back; a task leads back to the same column and place.

## Step 8 — Projects (decided 2026-11-29)

Page `redesign-step-8` (file `step-8-projects.html`, screenshots `shots/step-8/`, current state `shots/current-step-8/`, generator `build/step8.gen.js`). Scenes: desktop gallery; desktop project page on Instructions; desktop Team tab with a member open in project mode; tablet Running tab; phone gallery, Instructions, Running, a team member in the project.

### Correction shown for confirmation (the step-7 note)

The caption line under the intake column's head is removed. Three ways to mark the column the autopilot takes work from, all inside the head row so every column keeps one head height: A — a quiet tag "⚡ Autopilot" after the count (opens the autopilot settings; becomes "Stopped" in the attention tone or "Waits · 14:30"); B — the ⚡ glyph alone with the words in the tooltip; C — nothing in the column, only the board header's chip. Decision `intake-mark`.

Also corrected while drawing: a clickable card's hover is a background tint only (`renderer-components.md`, `card-hover.ts`); the neutral ring drawn on hovered cards in steps 5–7 is dropped. A ring stays only for a selected card.

### Current inventory (stand on fresh main, three projects created through the stand's API)

- Gallery: title with count and the line "One folder, one board, one set of standing instructions.", New project; a card per project — a key tile ("ATL"), an Autopilot pill, name, folder path cut at the end, description or "No description", then two icon rows: "Standing instructions" / "No instructions yet" · "N configurations", the agent or team or "No agent" · "N running · N waiting". A section "Run configurations without a project" when some exist (move into a project, or delete).
- Project page: "← Projects"; a hero card (key tile, name with a rename pencil, the folder path with copy, chips Card key / team / Autopilot, Change with chat, Open board, delete); then two columns of bordered section cards, each with an icon, a title and a help line — left: Description and instructions (Description field; Instructions with a three-line explanation, blocks with title, text, "~N tokens" and delete, Add instruction block, "A chat keeps what it started with."); right: Default agent or team, Knowledge (Open knowledge), Task board (Running, Waiting in To do, the autopilot control), Lessons from threads (Inherit / On / Off), Instruction size (Claude / Cursor / Codex rows that expand), Run configurations (New configuration with an inline editor: Name, Opens with, Folder, Project, Profile, Approvals, Model, Effort, Code mode; an empty state). Below, full width: Team · <name> (the explanation, Manage team, Members as large cards, "Team blocks only in <project>").
- Member sheet in project mode: the team's character, role and instructions as read-only boxes tagged TEAM, "Extra instructions for <project>", the size breakdown, the Model group with a TEAM tag per row (an overridden row carries an accent edge, the project's name and a reset), Tools & MCP, Pool, "Restore team settings".

### Kept as the user decided earlier (`ui-teams.md` → Project overrides, `apps/ui/AGENTS.md` → Projects and the board)

One folder, one board, one set of standing instructions per project; the card key; Change with chat opens the project's chat; overrides of a team live on the project's page (member settings, extra instructions, team blocks only in the project, Restore team settings, Manage team opens the team's page); the team's own text is read-only here; stages take no project addendum; the project's instructions reach every member and name no audience; kept overrides of other teams are listed with Remove; autosave with the drift refusal that keeps the typed text and offers Reload; a queue figure not read yet draws no figure (its slot is reserved).

### Proposal (direction A, the shared page skeleton)

- Gallery: the 46px header (title, count, the primary New project); cards in the team-library anatomy — colour dot, name, key (mono), an Autopilot tag (attention tone when stopped), the folder as its last two folder names after "…/" behind a folder glyph (the whole path in the tooltip; owner, 2026-12-01: the path cut from the left was too long), a two-line description, the board at a glance (owner, 2026-12-01: "more information" on the card) — a slim bar split by column in the status colours with "N tasks · N in review · N done", or "No tasks yet" — then a footer with who runs (team avatars, an agent, or "Choose who runs" in the attention tone) and "N running · N waiting" only when not zero. "Run configurations without a project" as rows with a "Move to" picker and delete.
- Project page header: crumb "Projects › ● name", the save state beside it (Saved / Saving… / "The project chat is changing it" / "Changed elsewhere" with Reload), Change with chat, Open board, the ⋯ menu (Rename, Copy folder path, Delete project).
- A one-line summary under the header: key, folder (its last two folder names, the whole path in the tooltip and on copy; owner, 2026-12-01), who runs, running and waiting, the autopilot state.
- Two tabs (owner, 2026-12-01: "Две вкладки" — Running and Team were folded into Settings, so a project that runs as one agent is offered a team instead of a Team tab with nothing in it). **Instructions** — Description (with none, a "No description yet." line and Add description in its title row, which opens the field; no empty field box — owner, 2026-12-01); instruction blocks as rows with one open (title, text, size, delete), a one-line explanation under the list; on a wide window Instruction size sits beside the blocks (one stacked bar per CLI: Geniro, yours, this project, memory; a row expands into its parts). **Settings** — Runs as (agent or team; an agent's model rows inline; for a project that runs as one agent, a "Run as a team" row with a picker of the library's teams, or Open Teams when the library has none); for a team project, the team as the project runs it right after Runs as — one line saying whose runs the changes apply to and Manage team, Members as the team page's rows with "N changed for <project>", Team blocks only in the project; Task board (Running, Waiting in To do, Open board, the autopilot rows with its warning and its stopped / waiting states); Run configurations (rows with drag, one open as the same settings rows the new chat uses); Lessons from threads; a Knowledge link row; kept overrides of other teams last.
- Member sheet in project mode: the same four-tab sheet as on the team page. Role — the team's role and instructions as read-only text tagged "Team" with Open full text, then "Extra instructions for <project>". Model — every row tagged "Team" or, once changed, with the project's dot and name and a reset arrow; Pool the same way; Restore team settings at the bottom.
- Dialogs: Delete project says what goes (board, instructions, configurations, overrides) and what stays (the folder, the chats).
- Phone: the gallery is reached from More; the project page keeps the header, the summary (wrapping) and the tabs; long section sub-labels are dropped.

### Decisions

| Key | Question | Options | Recommended | Decided |
| --- | --- | --- | --- | --- |
| `intake-mark` | Mark of the autopilot's intake column (the correction) | tag ("⚡ Autopilot" in the head row) / glyph (⚡ only) / none (only the header chip) | tag | **tag** |
| `pj-gallery` | Project gallery | cards (as teams) / rows | cards | **cards** — a table of rows since 2026-12-28 (owner, after Linear) |
| `pj-page` | Project page | tabs (Instructions · Running · Team) / column (one long column of sections) / cards (two columns of cards, as now) | tabs | **tabs** — two since 2026-12-01: Instructions · Settings |
| `pj-override-mark` | Mark of a setting changed for the project | tag (project dot and name, reset arrow) / bar (a straight short bar at the row's edge, name, reset) | tag | **tag** |
| `pj-summary` | Summary under the header | strip (one line of facts) / hero (a large block with the key tile, as now) | strip | **strip** |
| `notes` | Free text | | | |

Open point for the implementation: the "accent edge" of an overridden row is recorded in `renderer-components.md` (`OverridableRow`); whichever option `pj-override-mark` gets, that rule's wording changes with it.

## Step 9 — Knowledge (decided 2026-11-29)

Page `redesign-step-9` (file `step-9-knowledge.html`, screenshots `shots/step-9/`, current state `shots/current-step-9/`, generator `build/step9.cjs` with `build/step9.css` over `build/lib.cjs`). Scenes: desktop list with a document open; desktop with an agent's proposed change; desktop editing; tablet with the list collapsed on the History tab; phone list, document, review, edit.

### Changed (user decision 2026-12-31)

The list and the document's page are the ones described at the top of this file ("Knowledge and Connections").

### Changed (user decision 2026-12-28)

`kn-layout` is **pages** now: the list takes the whole page in cards, as Connections does, and a document opens in its place with the way back, its place in the list ("2 / 6") and arrows. The tablet's folding list is gone. A row is the title and when to read it, one line each, and when agents last read it.

### Changed (user decision 2026-12-23)

These replace the matching lines of the proposal below; the two panes, the tablet's folding list, search, the filters, the tabs, the edit form, the review and the diff stay.

- List: documents stand in groups by place (a project, a team, Global) under headers that fold and show the group's count; the header of the page carries no count. A row has the title without the place's name at its start, on up to two lines (one of up to 60 characters is never cut), when to read on one line, and when an agent last read it. The tag "Search only" is gone; a document listed in every new chat says "In every new chat". A list narrowed to one place says "Only Global: 7 of 51 documents" with Show all. A zero is not drawn.
- Document: the meta line is a box — When to read, Who can read it, List it in every new chat (a switch) — then "Changed … · Read by agents …" with Details (handle, version, size) and Show source.
- An unreviewed document is rendered as Markdown with Show source, and one line says when the view leaves part of the source out. Text under review stays raw or a diff.
- The ⋯ menu: Copy reference, Export as Markdown, Archive, Delete…. The delete dialog offers Archive instead for an active document, and an archive can be undone from its notice.
- An archived document offers Restore in its history and on a waiting change; restoring a version and Approve come back once it is restored.

### Current inventory (stand on fresh main, six documents created through the stand's API)

- List page: title with count and the line "Documents agents read when a task calls for them.", New document; a filter row — a place select (All places / Projects / Teams / Global), a wide search field, a status select (Active / Waiting for review / Archived); bordered rows: title, a place badge, the badges "New · waiting for review" / "Change · waiting for review" / "Archived" / "Search only", the when-to-read line, a meta line "handle · size · date · author".
- Document page: "← Knowledge", the title with its place badge, Edit, a ⋯ menu (History, Export as Markdown, Search only / Load into every chat, Archive / Restore; Delete with "Its text and every version go. This cannot be undone."); the handle chip, Copy reference, "Stored in Geniro"; a bordered "When to read" box; the text rendered as Markdown; a footer "rev N · size · date · author".
- History page: "← <title>", revisions at the left (rev, Current, who and when), the unified diff of the picked revision at the right, "This is the current text." or Restore.
- Form page: Title, When to read, Handle, Place, Text (the Markdown editor opened on plain edit, no live preview), with "Give the document a title." and the stale refusal that keeps the typed text and offers Reload.
- Review page: "← Waiting for review", "When to read:", the proposed text drawn raw or as a unified diff, Copy proposed text, Approve (confirm: "The next read returns this text. A run already going keeps its index until it ends.") and Reject; a stale proposal offers its text, never Approve.
- Elsewhere: deleting a project or team asks what happens to its documents (Move them to Global / Delete them too).

### Kept (`ui-knowledge.md`)

Three places (Global, a project, a team); the handle and Copy reference; a document is either in every chat's index or Search only; archive and delete; revisions with restore; agent writes wait for the user's review when the setting says so; a stale proposal can only be copied and rejected; text under review and an unreviewed document are drawn raw, never as rendered Markdown; the editor has no live preview or syntax colouring (a 256 KB document would redo it on every key); lists are the daemon's and re-read on its event; Markdown export is refused on a paired device.

### Proposal (direction A, the Chats skeleton)

- Layout: the 46px page header (title, count, the primary New document) over two panes — a 332px list and the document. A tablet collapses the list while a document is open (a toggle in the document head brings it back); a phone shows them as two screens, reached from More.
- List pane: a search field, then quick filters All N · Waiting N · Archived N (the Waiting count in the attention tone) and one place chip. Rows without borders: title, one state tag at the right (New / Change in the attention tone, Search only, Archived), the when-to-read line (two lines at most), a meta line with the place (globe, the project's colour dot, or the team's avatars), size and time. A row waiting for review carries the straight attention bar; the selected row is a tone; an archived row is dimmed. Search highlights the matched words.
- Document pane: a 46px head with the title once, its place, Edit and the ⋯ menu (Export as Markdown, Search only / Load into every chat, Archive, Delete); tabs Document · History N; one meta line at the top — the handle with copy, "In every chat's index" / "Search only — agents find it, no chat starts with it" / "Archived — agents no longer find it", the revision and size, who changed it and when, and who read it last; "When to read" as a labelled line without a box; the text in a 720px reading column.
- Review: on the document itself. A bar in the "needs you" anatomy (straight attention bar, who proposes, from which thread, how long ago) with Reject and Approve; under it the tabs Proposed change · Current text · History; a unified diff for a change, raw text for a new document; "+N −M" and Copy proposed text. A stale proposal's bar is neutral and offers Copy proposed text and Reject only. Approve keeps its confirm. On a phone the two buttons dock at the bottom.
- History: a tab of the document — revisions at the left (rev, Current, who and when, +N −M), the diff of the picked one at the right, "Restore rev N" with the note that it makes a new revision.
- Edit: in the document pane — Title and Place in one row, When to read and Handle in the next, then Text in a plain monospace editor with a Write / Preview switch and "N KB of 256 KB"; Cancel and Save in the head; the stale state in the head ("Changed elsewhere · your text is kept", Reload); field errors under the field.
- Empty states: no documents (with the one primary button), nothing found (says how the search matches), nothing waiting.
- Dialogs: Approve confirm, Delete document, and the documents' fate when a project or team is deleted.

### Decisions

| Key | Question | Options | Recommended | Decided |
| --- | --- | --- | --- | --- |
| `kn-layout` | Page layout | split (list at the left, document at the right) / pages (a list page, then a document page; as now) | split | **split** |
| `kn-filters` | List filters | quick (All · Waiting · Archived and a place chip) / selects (two dropdowns, as now) | quick | **quick** |
| `kn-history` | Revision history | tab (a tab of the document) / page (a separate page, as now) | tab | **tab** |
| `kn-review` | Reviewing an agent's write | inline (on the document, a bar with Reject and Approve) / page (a separate review page, as now) | inline | **inline** |
| `kn-meta` | Document facts | top (one line at the top, with who read it last) / bottom (under the text, as now) | top | **top** |
| `notes` | Free text | | | |

Tooling note: from this step the mock generator lives on disk (`build/lib.cjs` loads the CSS and static strings from `build/step8.gen.js`; each step is `build/stepN.cjs` run with node), so a restarted session loses nothing. The durable HTML copies from this step on reference their "as it is now" screenshots under `shots/current-step-N/`; the published page references a scratchpad copy of the same files.

## Step 10 — Stats (decided 2026-11-29)

Page `redesign-step-10` (file `step-10-stats.html`, screenshots `shots/step-10/`, current state `shots/current-step-10/`, generator `build/step10.cjs` with `build/step10.css`). Scenes: desktop top of the page; desktop further down; tablet with Threads picked; phone top, breakdown, tokens and tools. The charts on the page are live (hover shows a day's figures).

### Current inventory (stand on fresh main with the usage seed)

- Header: "Stats", today's date, a period control (Today / 7 days / 30 days / 90 days / All time).
- Fourteen equal tiles in three bordered grids: Spent, Cost per turn, Turns, Agent time; Threads, Pull requests, Lines, Avg time per thread ("over N threads"); Tokens in, Tokens out, Cache read, Cache written, Thinking, Cache hit rate. A value the CLI did not report is drawn as "—".
- "Per day" — one large chart with a six-way switch (Spend, Tokens, Threads, Pull requests, Lines, Avg time), dashed gridlines, a hover that compares the day's figures.
- Five breakdown columns in one bordered row: By agent, By model, By project, By team, By thread (Show all N); each row a name cut to fit, "$ · tokens" and a bar. A line "Lessons — reflections spent … · check … in this period."
- Three tiles: Threads with goals, Goals achieved, Thread outcomes.
- "Tools and MCP servers": two tables or their empty lines.
- At the bottom: "Cumulative spend" (a line) and "Tokens in vs out" (stacked, with a legend).
- Colour rule in `chart-theme.tsx`: colour names the quantity — money is caramel, tokens are cool; breakdown bars use the warm ramp by position.

### Kept (`daemon-stats.md`)

Every figure is the daemon's, counted over every row; the five periods; a value not measured is "—" with its reason, never zero; the breakdowns by agent, model, project, team and thread; the Lessons spend line; tools and MCP tables; the per-day hover; chart colours come from one theme file.

### Proposal (direction A, the shared page skeleton)

- Header (46px): title, the dates the period covers, the period control. On a narrow window the labels shorten (7d, 30d, 90d, All).
- Four leading figures as tiles of one fixed height — Spent, Agent time, Threads, Pull requests — each with a per-day sparkline and a per-day or per-thread sub-figure. The picked tile (a tone, no ring) chooses what the chart below draws. The rest in one line: cost per turn, turns, lines added and removed, average thread time with its thread count.
- One chart block for the picked figure: thin columns per day (at most 24px, rounded at the data end, a 2px gap), solid hairline gridlines, clean axis ticks, a hover tooltip with the day and its figures, a "Per day / Running total" switch (the running total is one 2px line with a 10% wash and its value labelled at the end) and a button that shows the same data as a table.
- "Where it went": one ranked table with a dimension switch (Agent, Model, Project, Team, Thread) — name in full, spent, a share bar with its percentage, tokens, turns, time; "Show all N" for threads; a row whose CLI reported no cost says so instead of a bar; the Lessons line under the table.
- Tokens: one strip of six figures (in, out, cache read, cache written, thinking, cache hit rate) and a stacked per-day chart of in and out with a legend.
- Goals and outcomes: two figures (threads with goals, goals achieved, each with its counts) and Thread outcomes as one segmented bar — done, partial, failed — each part labelled with an icon and a word.
- Tools and MCP servers: two tables (name, calls, errors, time).
- States: a skeleton of the final size while loading; "Nothing ran in this period"; a tile that reads "—" with its reason.
- Phone: tiles 2 × 2, the chart, then the blocks one under another; the breakdown's dimension is a picker chip and the table keeps name, spent and share.

### Colour (computed with the dataviz validator, not judged by eye)

- Money and every single-series chart are drawn in the neutral ink (bars in the secondary text tone, the hovered one in the primary). Caramel stays reserved for "needs attention" (direction decision, step 0–1); the app's present rule "money is caramel" conflicts with it — decision `st-money-color`.
- Tokens in / out: blue and aqua — `#257de0` / `#00b894` on the light surface, `#338ced` / `#00a888` on the dark one. Both modes pass the lightness band, chroma floor, CVD separation (ΔE 22.2 light, 18.3 dark) and the normal-vision floor; aqua on white is under 3:1 contrast, so the legend and the table view are required. Blue with violet was tried first and failed CVD (ΔE 4.9 light, 1.4 dark).
- Lines added / removed: the app's diff green and red fail CVD as chart series (ΔE 5.1 light, 5.0 dark), so the chart encodes direction by position — added above the zero line, removed below it — in one neutral hue.
- Breakdown bars are one hue for every row (the row carries its own label); outcomes use the status colours with an icon and a word each.
- Gridlines are solid hairlines (the present dashed ones read as a projection or a threshold).

### Decisions

| Key | Question | Options | Recommended | Decided |
| --- | --- | --- | --- | --- |
| `st-kpi` | Leading figures | hero (four with sparklines and one line of the rest) / tiles (fourteen equal tiles, as now) | hero | **hero** |
| `st-metric-pick` | What the chart draws | tiles (picked by pressing a leading figure) / switch (a separate switch above the chart, as now) | tiles | **tiles** |
| `st-breakdown` | Breakdowns | table (one ranked table with a dimension switch) / columns (five columns side by side, as now) | table | **table** |
| `st-cumulative` | Running total | toggle (in the same block) / separate (its own chart at the bottom, as now) | toggle | **toggle** |
| `st-money-color` | Colour of money on charts | ink (neutral; caramel only for attention) / caramel (as now) | ink | **ink** |
| `notes` | Free text | | | |

## Step 11 — Settings (decided 2026-11-29)

Page `redesign-step-11` (file `step-11-settings.html`, screenshots `shots/step-11/`, current state `shots/current-step-11/`, generator `build/step11.cjs` over `build/step11-a.cjs`, `build/step11-b.cjs` and `build/step11.css`). Scenes: desktop Agents (an agent expanded); desktop Memory › Entries; tablet Storage; phone section list, Agents, General, Memory › Waiting, What's new, a value picked in a bottom sheet. One natural-size column per section with its states.

The published page is built with its "current state" images under the session scratchpad: the artifact store refuses images from `.geniro/planning`. The durable copy keeps the planning paths.

### Current inventory (stand on fresh main, plus `apps/ui/src/renderer/settings/`)

Layout: the app nav, a second column of eleven sections (General, Fast actions, Remote access, Sharing, Memory, Knowledge, Plugins, Search, System analysis, Storage, What's new), then the content. A section opens with an icon tile, a title and a description. A group is an icon tile, a title, a "?" and a note on the left (about a third of the width) and a bordered card of rows on the right. Every labelled setting has a hint; changes save by themselves.

- **General**: Getting started (Open setup guide); Agents (Re-check; a row per CLI with version and state — Ready, Update available · version with Update / Updating…, Not signed in, Not installed; an expanded row lists configurations with colour, name, folder, "Default setup", "Not signed in", Remove, "Sign in to a new configuration", "Add existing folder"; Keep an idle agent running for N min; Agents kept running at once N · Automatic with the memory estimate; Keep the Mac awake while agents work); Notifications (Show system notifications; Warn about memory and disk use; Delivery: macOS settings, Send a test); Appearance (Theme: System / Light / Dark); Archive (Archived chats: Keep for ever … Delete after a year); Transcript (Keep intermediate steps collapsed; Items loaded at a time); Custom instructions (Reply language; the text; Remove from existing chats; "Geniro already tells every agent this first"); Command center (standing instructions); Updates (Check for updates automatically; Status with Check now / Update now / Restart now); Diagnostics (Attach a debugger to the daemon; the ⌥⌘L debug log).
- **Fast actions**: Your actions (name and text, edit, delete asked once more), New action (name and text with length limits), the empty state.
- **Remote access**: the switch; when on — Open on a device (.local and IP addresses with copy, a QR), Pairing code (New code), Paired devices (Revoke), Public address (Get an address / Public via the tunnel provider with copy, QR, Close address). On a paired device the code reads "Shown on your computer".
- **Sharing**: Let agents share pages; Places to share to (default place, saved places of kind Google Cloud Storage / Amazon S3 / Your own command, each with Check and a state — Signed in, Sign-in required with "Sign in to …", Not checked, Check failed; Add a place); Expiry (Revoke shared pages: Never … After a year); Shared pages (Copy link, Revoke, Revoke all; each revoke asks).
- **Memory**: Memory settings (Shared memory; Agent notes: Saved at once / Wait for my review; Each CLI's own memory off); Clean up (counts, Review…, Forget cold entries automatically, Remove entries agents mark as not useful); Lessons (Reflections, Memory model, Check found lessons with, Spend, History); Entries (New entry; All entries opens a window with tabs In every chat / Search only / Waiting for review / Forgotten, search, Type and Scope filters; Waiting for review with Entries | Lessons); Import, export and reset.
- **Knowledge**: Agent knowledge; Agent writes: Saved at once / Wait for my review.
- **Plugins**: a row per plugin — on/off, name, buttons, folders (Every folder or a list), last run (Not run yet / Last run … / Failed …), "Not approved", "Changed since approved", "Invalid file", a menu (Show file in Finder, Run now in a folder…, Edit folders, Delete). Approval happens in the chat's Plugins block, not here.
- **Search**: Search by meaning (a one-time 346 MB model download; states: downloading with Stop, checking, loading, indexing, did not finish with Resume, a newer model, needs macOS 14); Memory notes, Knowledge documents, Chat messages; Index chats from (All time, Last 7 / 30 / 90 days, Custom days); delete the model and index.
- **System analysis**: Run an analysis (Period, the thread and signal counts with Show threads, Agent and model, List price, Start analysis; a working analysis; "No thread in this period has anything to analyse"); Past analyses (a row opens its report).
- **Storage**: In use with a breakdown bar and Measure again; Chats and "Teams and app" lists (Database with compact, chat files, agent conversations, search index, archived chats with a period choice, task files; window cache with Clear cache, logs, team backups, agent caches, plugins, app state, teams). Every delete asks first.
- **What's new**: search, a kind filter (All changes, New, Improved, Fixed, Internal), Jump to version, "N versions · this app is X", one card per version with coloured kind labels; after an update it opens on what was not seen yet.

### Kept

Every setting, its label and its hint; autosave; every delete asking first; the agent, share-place, search-model and update states; the Chats / Teams-and-app split of Storage; What's new opening on the unseen part; settings groups built from one shared component (`settings-group`), every labelled setting with a `hint`, every action button with a `title`.

### Proposal (direction A, the shared page skeleton)

- **Frame**: the 64px rail, a 224px section list (title, "Search settings", sections under four headings, a count only where something waits for the user), then one content column 680px wide (owner, 2026-12-01: centred in the pane, so no wide empty area stays on its right). The 46px header carries the section name and the save state (Saved / Saving… / not saved with Retry) in one fixed place; the section description is the first line of the content.
- **Sections**: General splits into three — Agents (the CLIs, their configurations, what is kept running, the setup guide), Instructions (custom instructions, reply language, the command center's standing instructions) and General (appearance, notifications, transcript, archive, updates, diagnostics). Thirteen sections under Agents · What agents know · Access · App.
- **Group**: a title (with an optional count and one action) over a tinted block of rows; no borders, no icon tile, no left-hand caption column.
- **Row**: label with a quiet "?", a one- or two-line description, the control on the right — switch, select, stepper, segments, field, button. Row height does not depend on state: progress sits inside the description line, the action slot is reserved, an error line has its place under the field.
- **Colour**: switches and bars are neutral (Ink). Caramel marks only what needs the user (Not signed in, Sign-in required, a download that did not finish, entries waiting for review) and is drawn as a short straight bar at the row's edge or as the count badge.
- **Agents**: one row per CLI (icon, name, version, state, one action, chevron); expanding shows its configurations and the two "add" links; states Ready / Update available / Updating… / Not signed in / Not installed / a skeleton while checking.
- **Memory**: four tabs — Entries (search, New entry, In every chat / Search only / Forgotten, Type and Scope; the list on the page), Waiting for review (Entries | Lessons, Approve / Forget / edit, Approve all), Lessons (settings, spend, history), Settings (memory settings, clean up, import / export / forget all). Owner, 2026-12-01, over the built page: no tabs — Waiting for review first while anything waits, its count in the attention tone and its lessons drawn as rows like entries with a ⋯ menu; then the settings groups, always visible; Entries last.
- **Search**: one group of switches and the period; "Model and index" with its size and Delete…; every model state as a row of the same height.
- **Remote access**: off is one row; on adds the addresses beside a QR, the pairing code in large mono digits, paired devices and the public address.
- **Sharing**: places as rows with their sign-in state and one action; expiry; shared pages with Copy link and Revoke; Add a place and Revoke as dialogs.
- **System analysis**: the run form as rows ending in Start analysis; a working analysis as one row with Open; past analyses as rows with their cost and "Waiting for you" / "Report kept".
- **Storage**: the total as one figure; rows with a neutral bar on one shared scale, the size and a reserved action slot; a skeleton of the same height while measuring.
- **What's new**: no cards — a version heading with its date, kind labels as an icon and a word in neutral ink, a hairline "You have seen everything below".
- **Tablet**: the same three columns with a 208px section list; storage descriptions wrap instead of being cut.
- **Phone**: Settings is reached from More — a grouped list of sections with a value or a count at the right, then one section per screen with a back header; a segmented control goes under its label; a select opens as a bottom sheet; switches are 40 × 24.
- **Motion**: an agent row expands over 180ms and pushes the rows below smoothly; a switch moves in 120ms; "Saved" fades in place; nothing loops except a spinner.

### Decisions

| Key | Question | Options | Recommended | Decided |
| --- | --- | --- | --- | --- |
| `set-sections` | Section list | split (General into Agents, Instructions, General — thirteen) / keep (eleven, as now) | split | **split** |
| `set-nav` | Section navigation | grouped (four groups by meaning) / flat (one list, as now) | grouped | **grouped** |
| `set-search` | Search across settings (a new feature) | yes / no | yes | **yes** |
| `set-group` | Group layout | column (title over a block of rows) / side (title left, bordered rows right, as now) | column | **column** |
| `set-memory` | Memory | tabs (Entries, Waiting for review, Lessons, Settings; the list on the page) / long (one long page, the list in a window, as now) | tabs | **tabs** |
| `set-storage` | Storage | rows (a bar on one scale) / stacked (one stacked colour bar and a list, as now) | rows | **rows** |
| `set-changelog` | What's new | plain (version sections, neutral kind labels) / cards (a card per version, coloured labels, as now) | plain | **plain** |
| `notes` | Free text | | | |

### Not verified

- The stand had three ready agents, no plugins, no shared pages, no paired device, an empty memory and the search model not downloaded, so those states are drawn from the component sources, not compared with a screenshot.
- The current phone and tablet layouts of Settings were not captured (the stand's width command does not resize the screenshot).
- "Install" on a not-installed agent, the "Documents → Open Knowledge" row and the per-device "Paired <date>" line are assumptions to confirm against the code during implementation.

## Step 12 — Service screens (decided 2026-11-29)

**Changed 2026-12-27:** first run, pairing, the fault screens, the update card and What's new follow the list at the top of this file; the look of these screens and the logo stay.

Page `redesign-step-12` (file `step-12-service.html`, screenshots `shots/step-12/`, current state `shots/current-step-12/`, generator `build/step12.cjs` over `build/step12-a.cjs`, `build/step11-a.cjs`, `build/step11.css` and `build/step12.css`). Scenes: desktop onboarding step 2 and step 4, the app with one alert strip, the update control and an in-app notice, the What's new dialog, startup; a paired tablet's pairing screen; phone pairing (typing, wrong code), lost connection, startup, a crashed screen.

Since this step the mock pages are photographed with `build/shoot.cjs` (plain CDP over a browser's debugging address; `agent-browser get cdp-url` gives one), because the Playwright tools are no longer connected.

### Current inventory (stand on fresh main for onboarding; the rest from the component sources)

- **Startup** (`components/startup-screen.tsx`): the logo, an indeterminate progress bar, "Starting Geniro" / "Opening your chats and teams", the elapsed seconds after 4 s, an explanation after 12 s ("Still working. A large history takes longer to open…"); a data migration reads "Updating your data…" with "Step N of M" and "This runs once…"; a failed start reads "The local engine didn't start", the reason in a mono box and Retry. A stale bundle reads "Loading the updated app…"; the root error boundary reads "Something went wrong." with the error in a `pre` and Reload.
- **Onboarding** (`onboarding/`, desktop only; owner, 2026-12-01: first run only, no way back in from Settings and no Close guide; 2026-12-03: first run only stays for setup, and only the tour reopens, from Help → Geniro guide, see Step 12b): a left rail (logo, "A little setup. A lot you can build.", four steps with a number or a check, "On your computer. In your control."), a main column with "STEP N OF 4 · NAME", a progress bar, Close guide, a large headline, a lead and the step body, and a footer with Back and Continue. The content is centred vertically, so the step header sits at a different height on each step (328, 442, 447, 380, 146 px on the stand).
  - Step 1 How it works: an "Example team" card (Plan — Build — Review as circles joined by a line) and three concepts (Agent, Profile, Team).
  - Step 2 Agents: the agent cards with their states, "Installed one just now? Geniro finds it on its own.", Re-check; footer "Set up later".
  - Step 3 Profiles: a row per agent ("Default setup" / "Default setup + N profiles" / "Profiles aren't available for this agent" / "Checking profile support…"), Add profile; footer "Skip for now".
  - Step 4 First launch: Start a chat (Agent), Create a team (Build with AI with an optional description, Start with an example, Draw a graph, Import YAML; Agent), Explore Geniro; the primary button reads Open chat / Create team / Choose YAML file; errors "Connect an agent in step 2 first, or choose Explore Geniro." and "We couldn't complete that setup action. Your choices are still here."
- **Pairing** (`components/pairing-screen.tsx`, a device that opens the gateway): a card "Pair this device", "Enter the 6-digit code shown in Geniro's Settings on your Mac.", one code field, the server's refusal ("Incorrect code.", "Too many attempts — try again later." with "Try again in …"), "Pair this device" / "Pairing…".
- **App update** (`components/update-control.tsx`, `updates/update-status.ts`): a control in the title bar that reads the version with a download icon (install), a percentage or "updating" / "installing" (pulsing), "restart", "retry" (red), or a read-only version when the install cannot update itself; its tooltip carries the sentence. After an update "What's new in Geniro" opens once as a full-window dialog: "from → to", every change between as one list per kind with its release, Full changelog, Got it.
- **Notifications**: system banners posted by main (title = the thread's label): waiting for your answer / approval / to continue it; a finished turn (the first line of the answer, "(N commands still running)", "The turn finished."); "Failed: …"; an agent's own notice; a share waiting for sign-in; lessons filed; a resource alert. In-app `ActionNotice` (icon tile, title, detail, one action, dismiss; 8 s, paused under the pointer) is placed by each screen that uses it (Command center, Settings → Memory).
- **Alert strips** (under the title bar, in the flow: the page below moves down while one shows — the exception to "no layout shift", user decision 2026-12-21): `ConnectionBanner` (red: "Geniro isn't responding. Your chats are safe.", or "Your Mac isn't answering." on a paired device, with the reason behind a "?" and Retry) and `ResourceAlertStrip` — one warning row per alert (a thread's memory, a thread growing, memory pressure, low disk) with Open processes, Stop command / Stopping… and a dismiss; every alert adds a row. `ErrorBanner` is the dismissible error or warning inside a page.

### Kept

The six onboarding steps (Step 12b) and every branch of the last one, Where to start; every text of startup, errors, pairing and notifications; nothing installs without a press; What's new opens once per update and only in a packaged build; system banners stay the OS's; the alert actions; onboarding and the update control are desktop only, a paired device sees pairing, startup, What's new (closed on one of the two, it opens on neither again), the connection strip and the error screens.

### Proposal (direction A, the two user rules)

- **Startup**: the logo, a 192px hairline progress line, the title, one detail line and a reserved two-line slot for the explanation, so nothing moves when the seconds and the explanation appear. A migration with known steps draws a determinate line. A failed start adds "Copy details" beside Retry (new).
- **Onboarding** in the app's skeleton: a 248px step list (rows with a number, a check when done), the 46px header ("Step N of 4", a four-segment progress, the step name), a centred 680px column that starts at the same height on every step, and a 56px action bar pinned to the bottom (Back at the left, the skip and the primary action at the right, the primary's label changing in place).
  - Step 1: the example team as three member rows (avatar, name, what it does) instead of circles joined by a line.
  - Step 2: the agent rows of Settings → Agents (Ready / Not signed in with Sign in / Not installed with Install / Installing…), one row height.
  - Step 3: one row per agent with its profile summary and Add profile; a skeleton in the button slot while support is checked.
  - Step 4: three option rows with a radio at the right; the picked one opens in place (agent picker; for a team — four ways, the optional description, the agent). Errors are a line above the action bar.
  - Wording: no "graph" — "Bring several agents together, each with a role.", "Describe the team. An agent helps you assemble it.", "Planner, Builder, Reviewer. Edit each role to fit your work.", "Start empty — Add the members yourself." (was "Draw a graph"), "Import YAML — Bring an existing team in.", "Team: Agents with clear roles that hand work to each other."
- **Pairing**: the same card without a border, the logo above it (new), the code field with a reserved error line under it, a full-width button.
- **Update control**: words instead of a bare version — "Update 1.351.0", "Updating 62%" with a small bar, "Installing…", "Restart to update" (the filled neutral button), "Update failed · Retry", "1.351.0 available" where the install cannot update itself; neutral ink; it stands leftmost in the title bar's right cluster so its width never moves the other glyphs.
- **What's new**: a centred 680px dialog with the same content — the range, the sentence, lists per kind with the release at the right and a description under New entries, Full changelog, Got it.
- **Alert strip**: always one 32px line under the title bar — icon, the headline in ink and the culprit in secondary text (cut with an ellipsis), the alert's actions, a dismiss. Several alerts stay one line with an "N more" chip that opens the list (each with its own actions); a lost connection outranks warnings. Warnings use the attention tint, a lost connection the failure tint. Low disk offers "Open Storage" (new).
- **Activity and search** (2026-12-27, the five-sections redesign): the title bar's Background work and App usage glyphs are one **Activity** button (spinner and count while a chat works or background work runs; its panel lists the chats at work and the background jobs, then pages for This Mac, Agents at work, Agents on standby and Finished in the background). Chat search groups the matches of one chat under its name, shows them without markdown marks, keeps its rules behind a "?" and on a phone is a page of its own with Cancel.
- **Error inside a page**: a tinted row (failure or attention), icon, the whole message wrapped, one action, a dismiss.
- **In-app notice**: one place — bottom centre, floating over the page, never moving it; title, optional detail, one action, dismiss; 8 s, paused under the pointer.
- **System notifications**: unchanged (drawn by macOS); listed on the page for completeness.
- **Phone and tablet**: pairing and startup centred; the connection strip wraps to two lines with a 30px Retry; the crashed-screen message wraps inside its box.
- **Motion**: the strip slides in over 180 ms and moves the page once; a notice fades in over 160 ms; the onboarding body cross-fades between steps while the header and the action bar stay still.

### Decisions

| Key | Question | Options | Recommended | Decided |
| --- | --- | --- | --- | --- |
| `svc-onb-layout` | Onboarding frame | app (header and actions pinned) / centered (as now) | app | **app** |
| `svc-onb-example` | Example team on step 1 | rows / nodes (as now) | rows | **rows** |
| `svc-onb-words` | Onboarding wording | members (no "graph") / keep | members | **members** |
| `svc-strips` | Alert strips | one (one line and a counter) / stack (a row per alert, as now) | one | **one** |
| `svc-update` | Update control | words / version (as now) | words | **words** |
| `svc-whatsnew` | What's new after an update | dialog (centred) / full (full window, as now) | dialog | **dialog** |
| `svc-notice` | In-app notices | bottom (one place) / local (per screen, as now) | bottom | **bottom** |
| `svc-new-actions` | Three new actions (logo on pairing, Copy details, Open Storage) | add / skip | add | **add** |
| `notes` | Free text | | | two notes, below |

**User notes on step 12 (2026-11-29), with two screenshots sent in chat:**

1. "Мы до этого договорились, что в текстарии, когда я начинаю новый чат, все эти опции не будут в одной линии, а будут скрыты в сабменю, потому что сейчас это перегружено." — the step-12 scene drew the new-chat composer with five chips in one row (agent, project, folder and branch, profile, model). That was a stale drawing (`M.newChat`, the step-1 row variant), not a change of mind: the decision `composer-setup = where-above` stands — a "in ● Project · branch" pill under the heading and ONE chip "agent · model" in the composer, whose popover holds model, effort, approval, profile and more. The step-12 page was republished with the decided composer (`M.newChatV1`). Every later drawing of the new-chat screen must use `M.newChatV1`.
2. "Давай сделаем немножко более цветасто… очень многие элементы сливаются. Например, в New-окне эти фичи и багфиксы… сейчас различаются только иконками, но не цветом. Давай их сделаем более различимыми с помощью цвета." — the user's screenshot is the What's new dialog with the neutral kind labels. This revises `set-changelog = plain` in one respect (kinds get colour; versions stay plain sections) and the Ink rule "caramel is the only colour": colour is now also used to tell kinds, types and states apart. The colour layer is proposed in step 13.

**Third rule from the user for the whole redesign (from note 2):** things that differ in kind differ in colour too, not by icon alone — a little more colour, so the eye can tell them apart.

### Not verified

- Only onboarding was captured on the stand. Startup, a failed start, pairing, the update control, What's new, the strips and the notices are drawn from the component sources; the connection strip was seen on the stand for a moment but not photographed.
- The texts of the in-app notices on the page are examples, not the app's own.
- The current phone and tablet look of these screens was not captured.

## Step 12b — onboarding tour and settings (decided 2026-12-03)

**Replaced 2026-12-27** by the three-step first run at the top of this file. The tour's scenes and rules 3, 5, 6, 7 and 8 stand.

Page `redesign-step-12b` (file `step-12b-onboarding.html`, screenshots `shots/step-12b/`, references in `references.md`). The frames and the scene and settings data are the approved plan page v6; the Russian narrative, the callouts, the side panel and the Today / Proposed switch are left out.

Colours are the neutral surfaces and the meaning hues of the approved prototype, which Part 0 shipped: sky `#4ab3f4` / `#0b78b8`, green `#1fb46a` / `#0f8546`, violet `#8468e8` / `#5b3fd0`, caramel `#e0aa68` / `#a2671f`, crimson `#f0506e` / `#d6304f` (dark / light).

### Decisions

1. **Structure: six steps.** What is Geniro (`intro`) → What you can do, the tour (`tour`) → Agents → Profiles → Settings (`settings`) → Where to start (`start`). Agents and Profiles keep their approved bodies; "First launch" is renamed "Where to start". The tour's "Skip tour" skips to Agents; progress is saved per step. User, 2026-12-03: "A · 6 шагов".
2. **Settings step: 17 settings in seven groups**: Memory and learning, Search, While agents work, Access and sharing, How agents answer you, Appearance, Housekeeping. The user chose 17 over the recommended 14 (adds the theme, the idle-agent time and archived chats).
3. **The tour's scenes are animated.** A scene plays once when its feature opens; Replay plays it again; under reduced motion the last frame shows at once. Nothing else loops, except the busy spinner.
4. **Only the tour reopens**, from Help → Geniro guide, in a window over the app. The setup steps stay first run only, with no way back in from Settings. This revises the 2026-12-01 "first launch only" decision for the tour alone.
5. **The "обучалка" (help, knowledge base) request** is met by the tour, which shows Geniro's own features: Knowledge, memory and lessons. No built-in help centre.
6. **Remote access starts off for new installs only.** A profile keeps its stored value: the settings migration writes `remoteAccessEnabled: true` only into a settings file that lacks the key.
7. **Search by meaning downloads its model at once** when it is switched on from the settings step, as it does on the Settings page; the row shows the download line with Cancel.
8. **The tour once after an update.** A profile that finished onboarding before this release sees the tour once: What's new opens first, and the tour opens right after it closes (8.1). A profile that finishes the new onboarding never sees it by itself.
9. **The tour is eight animated scenes and one static card**: Chats, Your agents, Teams, Team on the fly, Command center, Task board, Memory and knowledge, Lessons and analysis, then "And more" (browser, pages and cards, stats, phone).
10. **The saved step is stored by name** (`intro`, `agents`, `settings` …). The old numbers 0–3 are mapped once by a settings migration.
11. **The first step carries the move-in choices** (user, 2026-12-03, after the build: "Да, в этом же PR"). Step 1 is now Welcome (`intro`): the heading and lead, then "Bring your work in" — Shared memory, Notes your CLIs already keep (Import…, the Settings → Memory import), Each CLI's own memory off, and Search by meaning — then the three facts. The three ways to work leave step 1, since the tour shows chats, teams and the board. These four rows leave the Settings step, which keeps 14 settings in six groups (Search goes). The intro and settings shots predate this decision and differ from the app in exactly those rows.

### Changed in earlier steps

- Step 12, Onboarding (owner note): first run only stays for setup; only the tour reopens, from Help → Geniro guide (2026-12-03). The old frame's Close guide becomes the guide window.
- Step 12, Kept: the onboarding steps are six now, see Step 12b.
- Step 11, three Settings rows read the onboarding line from the settings catalog, so both screens describe a setting in the same words: Search by meaning (the catalog line, then the one-time download while it is off), Remote access (the catalog line, then "Off, the port is never opened at all." or "This Mac listens for devices on your network.") and For every agent (the catalog line under the box, which keeps the old wording). Step 11's frames show the old lines for the first two.

### Shots

Twenty references in `shots/step-12b/`: intro, tour (the Chats scene at its last frame), settings, start and the guide window, each in light and dark, as the desktop frame and the narrow frame. Agents and Profiles have no shot here: their bodies are the approved step-12 bodies, and only their step count changes (3 and 4 of 6).

### Not verified

The shots are the mock. Their match on the app is checked on the stand (the implementation plan, section 9).

## Step 13 — Design system and the final spec (decided 2026-11-29)

Page `redesign-step-13` (file `step-13-design-system.html`, screenshots `shots/step-13/`, generator `build/step13.cjs` over `build/step13-a.cjs` and `build/step13.css`). It opens with the answers to the user's notes, then the design-system sheet, the summary of every decision and the implementation plan.

### User notes handled here

1. **New-chat composer** (step-12 note 1): redrawn as decided (`composer-setup = where-above`): a "in ● Project · branch" pill under the heading, one chip "agent · model" in the composer, its two-pane menu open (agents and teams; model, effort, approval, profile, more settings). Steps 11 and 12 pages were republished.
2. **More colour** (step-12 note 2): a colour-for-meaning layer, shown at three levels on the same fragments (What's new dialog, chat list, memory entries, controls).
3. **Everything on one line** (sent in chat with a screenshot of the agent row: "Not signed in" sat 4px above the button beside it): the cause was a class-name collision in the mock (`.t-att` carried a bottom margin from the old thread styles). Fixed on the step-11 and step-12 pages. **Fourth user rule:** whatever stands in one row stands on one line — text, icon, state and button share one centre line. Every mock page is now checked by `build/shoot.cjs … align` (every centred flex row: children's centres within 1px); the old step-11 page fails it in four places, the fixed pages and step 13 pass with zero findings. The implementation needs the same guarantee: rows built from one row primitive with `align-items: center`, no margins on its children, and a review of every screen at the end of each phase.

### Colour for meaning (computed with the dataviz validator, both themes, all pairs)

| Token | Meaning | Dark | Light |
| --- | --- | --- | --- |
| `sky` | new, working, selected in level 3 | `#4ab3f4` | `#1493d8` |
| `green` | improved, done, ready | `#1fb46a` | `#12924f` |
| `violet` | fixed, the third kind | `#8468e8` | `#5b3fd0` |
| `attention` (caramel, unchanged) | needs you | `#e0aa68` | `#a2671f` |
| `failure` (crimson, was salmon `#e5846e` / `#b84a30`) | failed | `#f0506e` | `#d6304f` |

- Each hue has a soft fill (12–22% alpha) for tags and tinted rows. Text stays in ink; the hue is on the icon, the dot and the fill.
- sky / green / violet pass every gate against each other: worst pair normal-vision ΔE 19.1 dark / 20.4 light (floor 15), colour-vision-deficiency ΔE 14.3 / 14.6 (target 8), contrast at least 3:1 on the block surface. In the dark theme sky is slightly lighter than the validator's band for chart fills (L 0.73 against 0.70); it is used for icons and tags, not large fills.
- Rejected by measurement: blue with violet (normal-vision ΔE 10.9, deficiency 1.4), orange as a third kind (ΔE 7.8 from the old failure red, 10.1 from caramel in the light theme), magenta with aqua (deficiency 0.4).
- The old failure red was too close to caramel (ΔE 9.7 dark, 8.0 light); crimson is 20.2 dark and 15.5 light.
- Green against caramel and crimson is the inherent red-green pair (deficiency ΔE 2.7 and 0.9), so a state is never colour alone: it always carries its glyph and its word.
- Uses: change kinds New / Improved / Fixed / Internal = sky / green / violet / neutral; memory types Project / Reference / Feedback / About you = sky / green / violet / neutral; chat states working / completed / needs you / failed / stopped = sky / green / caramel / crimson / neutral; agent states Ready / Not signed in / Not installed = green / caramel / crimson. Charts may reuse sky and green for the tokens pair.
- Levels offered: `ink` (as decided at step 1), `meaning` (recommended: the table above, buttons neutral), `accent` (meaning plus a sky accent on the primary button, the selected nav item, a switch that is on and the focus ring: `#4ab3f4` with ink `#06202f` dark, `#0b78b8` with white light).

### Tokens of the sheet

- Surfaces (dark · light): window `#0d0d0d · #e9e9e9`, side columns `#131313 · #f2f2f2`, page `#181818 · #fcfcfc`, blocks and fields `#212121 · #ffffff`, hover / selected / chips `#2a2a2a · #e9e9e9`; hairline white 8% · black 10%.
- Text: `#ededed · #171717`, secondary `#a1a1a1 · #616161`, hints `#707070 · #949494`; primary button `#f2f2f2 · #171717`.
- Type: the system font as today (SF Pro on a Mac; the mocks use Inter at the same sizes); screen title 24/600, phone page title 22/650, page header 14/600, group title 13/600, body 13 (15 on a phone), description 12.5, meta 12, mono 12 without ligatures; tabular figures.
- Spacing in fours (4, 8, 12, 16, 24, 32); radii 6 tag, 7 button, 8 field and menu item, 10 block, 14 dialog, 16 phone sheet.
- Heights: title bar 38, page header 46, alert strip 32, button and select 28, field 32, menu item 30, setting row at least 44, phone button 44, phone tab bar 56 (since 2026-12-27 a phone press is 44, it was 40, and the tab bar 56, it was 48).
- Buttons: primary, secondary, ghost, danger × default, hover (tone only), pressed (tone only, no shift), focus (2px outline, 2px offset), disabled, busy (spinner, width kept); with an icon, icon-only 28, split button, full-width on a phone.
- Fields: text (empty, filled, focus, error with a reserved line), textarea, search, select (closed, open), stepper, segmented control, switch (off, on, disabled), radio, checkbox, setting row.
- Menus: icon, label, a key or a value at the right, a checked item, a submenu arrow, a disabled item, a danger item after a separator; the two-pane "who answers" menu; tooltip and the long "?" explanation.
- Windows: confirm dialog (what happens, Cancel and the action at the right), side sheet (title, tabs, content; slides over the page), phone bottom sheet, the bottom-centre notice.
- Chips and marks: control chip, the "where" pill, fast-action chip, quick filters with counts, neutral tag, coloured kind and type tags, state with a glyph, state with a dot, warning pill, waiting count, key caps, member avatars, project dot, the attention bar.
- Motion: `motion-fast` 120ms (hover tone, switch, checkbox, a button's label), `motion-base` 160–180ms (notice, tooltip, alert strip, a row opening), `motion-panel` 200–220ms (side sheet, bottom sheet, dialog), one curve `cubic-bezier(.2, 0, 0, 1)`, exits a third faster, reduced motion = fades only, nothing loops except the busy spinner. The page has six live demos.

### Implementation plan (proposed)

| Part | Scope |
| --- | --- |
| 0 Foundation | theme tokens (surfaces, text, the colour-for-meaning layer, radii, heights), motion tokens, the primitives (button, field, select, switch, segmented control, menu, dialog, chip, tooltip) with stories; one row primitive that guarantees the one-line rule |
| 1 Frame | title bar, nav rail, phone tab bar, the page skeleton, alert strip, in-app notices |
| 2 Chats | list, new chat, thread, cards, inspector |
| 3 Command center | project blocks, thread cards, the manager |
| 4 Teams, Tasks, Projects | library and team page, board and task panel, gallery and project page |
| 5 Knowledge and Stats | list with the document; figures, chart, breakdowns |
| 6 Settings | thirteen sections, search across settings |
| 7 Service screens | startup, onboarding, pairing, update control, What's new |

Each part is one pull request: `pnpm full-check`, stand screenshots at desktop and phone width, the alignment review, the feature's page under `docs/features/` and a changelog fragment.

New features inside the redesign (not redraws): search across settings; the logo on the pairing screen; "Copy details" on a failed start and on a crashed screen; "Open Storage" on the low-disk alert; onboarding wording without "graph".

### Decisions

| Key | Question | Options | Recommended | Decided |
| --- | --- | --- | --- | --- |
| `ds-colour` | How much colour | meaning / accent / ink | meaning | **meaning** |
| `ds-themes` | The current themes | replace (Light and Dark become the new ones) / add | replace | **replace** |
| `ds-font` | Typeface | system (as now) / inter (bundled) | system | **system** |
| `impl-plan` | How to ship | phases (eight pull requests) / one | phases | **phases** |
| `impl-first` | The first screen after parts 0 and 1 | chats / settings | chats | **chats** |
| `notes` | Free text | | | |

The tour is complete: thirteen steps decided. Implementation follows the plan above, one pull request per part, starting with part 0.

## Implementation log

### Part 0 — Foundation (merged 2026-11-29 as PR #738, commit `3f823a814` on `main`)

What shipped:

- `styles/themes/dark.css` and `light.css` re-valued to the Ink palette (page `#181818 · #fcfcfc`, side columns `#131313 · #f2f2f2`, blocks `#212121 · #ffffff`, hover `#2a2a2a · #ebebeb`, text `#ededed · #171717`, secondary `#a1a1a1 · #616161`). `primary` is neutral ink (`#f2f2f2 · #171717`).
- New tokens: `--attention` (alias of `--warning`, caramel), `--info` (sky), `--violet`, each with a foreground; `--override` and `--update` alias `--info`; `--overlay` (the scrim behind a window); `--control-height` 28px, `--field-height` 32px; `--dialog-radius` 14px; `--motion-fast|base|panel` 120 / 180 / 220ms and `--motion-ease`. Radii scale: `rounded-md` 6, `rounded-control` 7, `rounded-lg` 8, `rounded-xl` and `rounded-card` 10, `rounded-dialog` 14.
- 55 usages of `primary` moved by meaning: "needs you" → `attention` (approval, plan, team and plugin cards, the unread bar, wash and dot, the nav and tab-bar counts, the Settings waiting badge, the memory waiting block), "working" → `info` (run status, the spinner, working cards, task and stage states, live dots, the travelling dot). What's new kinds: New sky, Improved green, Fixed violet (glyph and dot; the word stays ink).
- Primitives: button (28px, radius 7, hover and pressed are tone only, a `busy` state that keeps the width), input and textarea (32px, radius 8), select and chip and stepper (28px), switch and checkbox (neutral), segmented control, card (radius 10), dialog (radius 14, scrim, fade-in), popover and menu (fade-in), tooltip. Focus is one outline (`focus-outline`, `focus-field`).
- Charts: `chart-1` neutral, `chart-2..5` green, sky, violet, pink (validated, all pairs, both themes).
- `scripts/stand/cdp.mjs align`: lists centred rows whose items' centres differ by more than 1px. Eight screens at desktop width and two at phone width: 0 findings.
- The artifact page's fallback palette (daemon `artifact-runtime.ts`) follows the new light theme.

Deviations from the decided values, with the reason:

- Light sky is `#0b78b8` (decided `#1493d8`) and light green `#0f8546` (decided `#12924f`): one step darker so the many places that colour TEXT with them clear 4.5:1 on white (4.78 and 4.70; the decided ones were 3.39 and 4.0). Re-validated with violet, all pairs: normal-vision ΔE 15.3, deficiency 8.6, all pass.
- Dark chart sky is `#3a9fe2` (inside the validator's band for fills); the UI sky stays `#4ab3f4`.
- `sm` and default buttons are both 28px (the app's 307 `sm` buttons are its normal button); `lg` is 32px.

Left for later parts:

- The window surface (`#0d0d0d · #e9e9e9`), the logo and the frame: part 1.
- The 40px phone button: per screen (a global `max-sm` height would override the 90 buttons that set their own height).
- Approval, plan and proposal cards still carry a caramel border round the card (user rule 1 wants a straight bar): part 2.
- The row primitive: with the first screen that needs it (part 1 or 6); the `align` check covers the rule meanwhile.
- ~~README screenshots (22) still show the old palette: re-shot once, in the last part.~~ Done: all 22 re-shot from the `readme` seed scenario.
- Comments in untouched files that still say "caramel" or "cream".
- Pre-existing: `stage-graph.spec.tsx`, `App.spec.tsx`, `memory.spec.tsx`, `Teams.spec.tsx`, `Chats.spec.tsx` time out or miss a lazy chunk when the machine is loaded (pass alone and on a re-run).

### Parts 1–7 — handed to other agents (2026-11-29)

The owner hands the rest of the implementation to other agents. One board card per part, each carrying the decisions of its steps, the rejected variants, the code it touches, how to verify it and the open questions found in this spec:

| Part | Card |
| --- | --- |
| Design system: shared components and rules | GEN-428 |
| 1 Frame | GEN-420 |
| 2 Chats | GEN-421 |
| 3 Command center | GEN-422 |
| 4 Teams, Tasks, Projects | GEN-423 |
| 5 Knowledge and Stats | GEN-424 |
| 6 Settings | GEN-425 |
| 7 Service screens and the README screenshots | GEN-426 |

The design-system card goes first, then part 1; parts 3–7 depend only on those two.

## Open questions resolved (2026-11-29, after the cards were drafted)

The card drafts listed 42 unclear or contradictory points. Twelve were put to the owner; the rest follow from a newer decision or are implementation detail. Where this section and an earlier step disagree, this section wins.

### Decided by the owner

| Part | Question | Decision |
| --- | --- | --- |
| 1 Frame | The ⌘K field promises chats, teams and tasks | Chats only: the field opens the existing chat search and reads "Search chats…". Search over teams and tasks is a later card |
| 1 Frame | Where the logo lives | In the window strip after the window buttons, on every page; in a browser over the menu, and over the folded rail too (user, 2027-01-01, below; it replaces 2026-12-30, the head of the whole menu and none in the rail). Differs from `shots/step-7/menu-*.png`, which draw none. The logo stays on startup, onboarding and pairing |
| 1 Frame | What the phone's More holds | Scheduled, Projects, Knowledge, MCP servers, Stats, Settings |
| 1 Frame | A title bar on phone and tablet | None in a browser (phone, tablet): the page header carries the title, the waiting count sits on the Chats tab and the nav rail. The Mac window always has the bar: it is the drag region |
| 2 Chats | The chat list row: two lines or three | Two lines, as decided at step 1; the state is a coloured glyph, the text stays ink. The three-line drawing on the step-13 sheet showed colour only |
| 2 Chats | The thread inspector on a tablet or in a narrow window (2026-12-02) | Always a column beside the thread, never a sheet over it with a scrim, in the desktop app and on a paired iPad alike: the chat list folds first (its button brings it back, and then the newer of the list and the panel keeps the room), then the thread gives up width. Overrides step 4's tablet drawing. The phone keeps its full-screen page |
| 2 Chats | The thread header squeezed to a few letters of title at iPad width with the side panel open (2026-12-02) | At a header 480px wide or less (its own width, not the window's) the member avatars leave it, who is working staying in the side panel's Agents tab; the status time («· 2h») moves into the status tooltip; the Browser and Terminal buttons move into the ⋯ menu, checked while their pane is open. The phone header and a wide header keep them all |
| 2 Chats | When the context ring changes colour (owner, 2026-12-16) | Neutral below 70%, yellow (`attention`) from 70%, red (`destructive`) from 90%, wherever a context ring is drawn; the composer's figures beside it take its colour. Overrides the single amber step near the limit |
| 2 Chats | A call's clock in the Team activity row (owner, 2026-12-16) | Last on its line, at the row's right edge under the state, so it never moves when the context and the spend arrive |
| 2 Chats | The pull request chip and its list (owner, 2026-12-30) | A failed check or a conflict adds one warning mark after the chip's words, and one that waits for the user turns the mark amber; the chip keeps its neutral ground in every state, and its tooltip says which and why. The manager's chip does the same. Merged and closed pull requests, a lone one too, stand behind one line, "Merged · N", shut each time the list opens |
| 2 Chats | A phone call row whose model name is long (owner, 2026-12-20) | The CLI, pool number and model chip stays on one line with the context ring, spend and clock under the title; the model is cut with an ellipsis down to a few letters and then left out whole, leaving the CLI and pool number (its full name in the chip's tooltip), and the readings never wrap, shrink or move. Only when even the CLI and pool number have no room beside the readings (a 375px phone and narrower with the largest figures) does the chip go above them, with its model, as before; a chip that names no model goes above them the same way, as a 20px chip over 18px readings, so that row grows 18px (the two 16px lines and 12px are the model rows'; fitting a single-line chip with no model to 16px is a separate owner decision). Replaces the chip that wrapped above the figures whenever its model did not fit, which grew the row by 12px |
| 2 Chats | The agent card in the side panel's Agents tab, after the shipped panel (owner, 2026-12-02) | The status (glyph and word) stands on the card's first line, after the name and before the context ring; the role moves to the second line before the CLI and model and gives way first; what the agent is on shows under them only when it says more than the status; every line after the face sits in the name's column. A solo chat's card drops its MCP plug, since the MCP servers section under it opens the same dialog; a team card keeps it. Running commands are two lines each (the command and its clock, then its note with Output and Stop), three shown and the rest behind Show N more. Overrides step 4's agent card drawing |
| 2 Chats | The thread's plugin blocks stacked under the agents in the Agents tab (owner, 2026-12-02) | They move to a fourth tab, Plugins, after Notes, left out while the thread has no plugin; it carries how many blocks there are and the state glyph while one waits for review; a failure is said in the title and drawn in its block. With four tabs every tab but the shown one draws its glyph alone (its label in the tooltip), since four labels do not fit the 360px column. The block loses Ask; its ⋯ menu gains Edit file. Overrides step 4's Agents tab drawing |
| 3 Command center | The manager's message box (owner, 2027-01-01) | An ordinary chat's composer, same look and controls: the field over the row of +, model and effort, context, microphone and Send; on a phone the one line a thread has until something is typed. Overrides the one-line composer of step 5 and of the manager's images in `references.md` |
| 3 Command center | The composer shelf inside an opened thread card | Removed, as drawn: head, chat and a one-line composer. Panels and tools are reached through Open in Chats |
| 3 Command center | The Needs-you gallery (2026-11-30, after the gallery shipped with neighbours peeking) | One large card, no neighbours and no stack, on every device; the card's anatomy as step 5's "Needs-you gallery cards" line says. Overrides the tablet drawing. **Reversed 2026-12-02**: neighbours peek at the sides again, and the card hugs its content |
| 4 Tasks | The intake column's queue figures (waiting, cannot start) | In the autopilot popover the tag opens, beside the cannot-start list. The tag itself reads only "Stopped" or "Waits · 14:30" |
| 5 Knowledge | "Who read it last" | The time only ("read 2h ago"): the daemon keeps no reader, and none is added |
| 6 Settings | How search across settings behaves | It searches a row's label and its hint (label matches first). A press opens the section and tab, scrolls to the row and highlights it briefly. No match: one line "No setting matches" |
| 6 Settings | Things the mock draws that the app may lack: Install on a not-installed agent, the "Documents → Open Knowledge" row, "Paired <date>" on a device | Add what is missing in part 6, so the screen matches the mock |
| 7 Service | What "Copy details" copies on the crashed screen | The message and the stack; the box shows exactly what is copied |
| 7 Service | "Update failed · Retry" drawn in red | The control stays neutral; only a crimson glyph marks the failure |
| 4 Teams | Stages and the Memory tab, after the shipped page (owner, 2026-12-02) | Stages: no Edit stages button (a stage row opens the editor, Add stage closes the chain on its own line); the rows are joined as a chain — each row's badge on one rail, a fork's alternatives on a short elbow off it; One lead / Relay carries a "?" explaining both. Memory tab: two groups — Team memory (what it is in one line, New memory, a search once there are entries, the list) and the lessons setting below; New memory and Edit open a dialog whose Type lists Project, Reference, Feedback and About you each with a line saying what it holds, and whose Scope says in words that the note is this team's. Overrides the step-6 Stages and Memory tab lines |
| 3 Chats | Review changes: the file list (user, 2026-12-17) | Files are grouped by the thread's pull requests, as GitHub's Files changed: each pull request is a root of one folding tree, its files under their folders; a pull request checked out in one of the thread's folders is read from it, the others from GitHub or GitLab, each pull request on its own, and take comments as a folder does, kept in Geniro and sent to the thread's agent, never posted to the host (user, 2026-12-17); work outside every pull request is a root of its own, after them. Pull requests and folders fold by press and by keyboard and stay folded per thread, with Collapse all and Expand all. On a phone a Files button beside Previous and Next opens the same tree in a bottom sheet. Each pull request is one frame on the right (one border, a divider between its heading and its files, its loading line inside it); the tree follows the scroll, ticks Viewed files and counts comments (summed on folders and pull requests), and its width is dragged from its edge and remembered (user, 2026-12-17). Supersedes the flat list of `sp-review.png` |
| 3 Chats | Review changes: the diff's gutter (user, 2026-12-18) | As GitHub's unified diff, not `sp-review.png`: a modified file has two number columns, old and new, side by side and as wide as the longest number; an added file has only new numbers and a deleted one only old ones; the number cells are tinted by the line's kind (added, removed, a quieter ground on context lines), a hairline parts them from a sign column of its own, and a hunk header is a full-width info band whose gutter cell holds the show-more-lines control. The line's + stands at the gutter's edge. A heading — a pull request's or a file's — folds on a press anywhere but its own controls. The changes chip states its comments as the speech glyph and their count, attention while any is not sent, success once all are; the words are in its label |
| 4 Teams | The member sheet (owner, 2026-12-17, card GEN-863) | One scroll with four headed groups — Runs on, Instructions, Tools, Results — and a jump row under the head; Results is read once it comes into view or its jump is pressed. Overrides step 6's `tm-sheet` = tabs |
| 4 Teams | The team page's tabs (owner, 2026-12-17) | Setup · Memory · Statistics. Setup holds Members, Stages, Instructions and Used by; the instruction-size readings (per member, the header total, Fresh session) move to Statistics, and the member sheet keeps the member's own size line, one line with Details |
| 4 Teams | A member's model and fallbacks (owner, 2026-12-17) | One Runs on chain: row 1 the member's own CLI and model chip, rows 2…N the fallbacks (the pool) with the same chips, moved up or removed, then Add fallback, then the approvals; a fallback's MCP switches and what it loads are in the Tools group. On a desktop the member row carries the shared model chip (the CLI's name beside it, "+N" for its fallbacks); a phone row opens the sheet instead. The free-text model field shows only for Custom…, and an id the CLI lists under an alias reads as that alias |
| 4 Teams | Whether the team page says a project changes it (owner, 2026-12-17) | Used by names how many members each project changes ("changes N members"), read-only, and opens that project's Who runs it. Partly overrides "the team page shows only Used by" (step 6, `ui-teams.md`): still no editing of a project there |
| 4 Projects | The project page's tabs (owner, 2026-12-17) | Instructions · Who runs it · Settings. Runs as moves from Settings to Who runs it (with Manage team), the only place it stands; Settings keeps MCP servers, the board and autopilot, run configurations, lessons and knowledge |
| 4 Projects | Seeing and undoing what a project changes (owner, 2026-12-17) | Who runs it lists every change of the overlay as one row — member · setting, the team's value struck through → the project's after its dot — each with ↺, and Undo all behind one confirm (the overlay's own blocks stay). The per-CLI defaults a project's chat sets (`allMembers`) are listed as "Every <CLI> member · <setting>" with ↺ only, still no editor. The override tag in the sheet stays (`pj-override-mark` = tag) |
| 4 Projects | Instructions for part of a team in one project (owner, 2026-12-17) | One list, "Instructions in <project>": the project's blocks ("Every run"), the overlay's blocks (the team and the members they reach) and each member's extra text ("<member> · extra"); Add instruction asks who reads it — Every run, or one member. Storage is unchanged and project-only blocks stay |
| 4 Teams, 4 Projects | Both pages made simpler (owner, 2026-12-23) | "People first". No tabs and no summary strip: the people stand first, one card each (face, name, role, the model they run on), then one row per setting that states its value and opens a page of its own under the same crumb. A member with backup accounts is still one card. Overrides steps 6 and 8 for these two pages (`tm-members`, `tm-sheet`, `tm-library`'s portrait card, `pj-page`, `pj-summary`, `pj-gallery`'s board bar) and the four 2026-12-17 rows above it on the member sheet, the team page's tabs, the project page's tabs and what a project changes. The `shots/` of the team page, the member sheet, the project page and both galleries are superseded. The board bar is back since 2026-12-28 in the projects table, as the open tasks by status. |
| 4 Teams | The member panel (owner, 2026-12-23) | Rows that state their value and open one level deeper in the same panel, with Back: Model (the CLI, model, effort and profile menu), Backups, Approvals, Tools; Role (with the name), Instructions, Character; Results. "Backups" is the word for the agent pool on these pages. There is no "apply to all" for backups |
| 4 Teams | An agent's own page (owner, 2026-12-27) | Name and Job title are two fields over one stored string. Cards stand in two columns with two lines of the role. The panel: Edit name and role, with New chat beside it once the shell can start one; Instructions, Character; Runs on (Model, Account, Backups, Permissions, Connections); Used in (Teams, Available in, Other agents can call it, Email on commits). Backups keeps its name. Overrides the words and the order of the 2026-12-23 member panel above |
| 4 Teams | The team page, its stages and its figures (owner, 2026-12-27) | A member is an "agent" on screen. Under the agents stand two groups of rows, How it works (Stages, Instructions, Knowledge, Memory, Results) and Settings (Available in, Default for, Followed by, Agents at the same time, Sign agents’ commits). A stage opens in the panel beside the list, a page on a phone, and is saved as it is typed: no Stages dialog, no draft, no Done; the same stages changed elsewhere ask Save mine or Use the new ones with the difference. Preview graph is in the ⋯ of Stages. An agent's panel: what stops it with its fix, Runs on, In this team, Reset at the foot. Results: four figures (Chats, Spent, Worked, Goals reached), By agent, then a row each for Calls between agents, Tools and connections, Stages, What agents read first. A list card names a missing sign-in ("1 needs sign-in"). Overrides the Stages dialog and the Statistics page of step 6 and of the rows above |
| 4 Teams | The team page (owner, 2026-12-28) | Two columns under the header and the description. Left: Stages as one list (who takes the first message, then each numbered stage with its title, goal and agents, a fork's alternatives as 2a and 2b on a rail, and "Then 2a or 2b" on the stage before them), then rows for Instructions, Knowledge, Memory and Results (chats, spend, time). Right: Agents as one row each with face, name, Lead, role, app and model, then Available in, Followed by, Agents at the same time and Sign agents’ commits. A stage still opens in the panel. Improve from past chats and Edit by chatting are buttons in the header (under the description on a phone); Preview graph moves to the page's ⋯. Default for is links at the foot, with no line when no project uses the team by default. On a phone one column: stages, agents, rows, settings. Overrides the two groups of rows of 2026-12-27 and the "people first" order of 2026-12-23 for this page |
| Settings, 4 Teams | Where the number of agents working at the same time is set (owner, 2026-12-30) | Settings → Agent apps, under While they work, after Agents on standby: Agents at the same time, No limit or a number, one for every team, on a phone too. The team page has no such row and a team file holds no such number. Overrides the row named in the two rows above |
| 4 Teams | The team's name (user, 2026-12-30) | The team's name stands over the description with a pencil that opens Edit team (name and description, the name alone for a team that follows another); the ⋯ menu has no row for it. A phone keeps the name in its header and puts the pencil there. Overrides "Edit name and description" in the ⋯ of the rows above |
| 4 Teams | Different in projects (user, 2026-12-30) | No page of its own: the row opens a panel over the team's page (a bottom sheet on a phone) with the explanation, the projects the team differs in, each with what differs there, and Set up for a project…, whose window asks for the project (Every project first, "Set up already" beside one that has its own) and the name |
| 4 Teams | The library and a project's page (user, 2026-12-30) | One team with its projects under it, never a card per copy. The library is full-width rows in the bands of Tasks: a band is a team (faces, name, "7 agents") that folds; its first row, Every project, opens the team; under it one row a project with its dot, its name, what differs in words and "2 need setup". Then Only in one project and The same in every project; no bands while no team differs. Filter (project, Needs setup) replaces All projects; Display groups by Team, Project or nothing and orders by Last changed or Name. A project's page (Teams › Dev Team › Shop) lists only what differs: Different here, one row an agent or a group of agents changed alike ("All 7 agents", "5 agents · Everyone but QA and Advisor"), the old value struck through and the new one bold, then Instructions only here (five, then Show all), neither repeating the project its header names; at the right Needs setup, Results, Improvements and Everything else is Dev Team's, which opens it. Add a change makes the next one; the ⋯ of a row takes one back, to a rule for every agent of an app where the project has one, which is a row of its own. A long project name takes the room of the words after it in the list, never the other way round. On a phone one column, Needs setup first. Overrides the cards of the library, and the copy's page that repeated the whole team |
| 4 Teams | Email on commits (user, 2026-12-30) | No page of its own: the field stands in its row of the agent's panel, and what it is for is behind the "?" after its label. Empty, it shows the address the agent's commits carry without one, which the "?" gives whole. In the panel of an agent that follows another the reset at the foot is always there, off while nothing differs, so the first difference moves nothing |
| 4 Teams | Stage numbers (user, 2026-12-30) | A stage's number is its place in the list, top to bottom, on the team page, the preview graph, a proposal card and the stage panel, as the agents' instructions count. Alternatives branch off the rail without letters. Overrides "2a and 2b" above |
| 4 Teams | Results (owner, 2026-12-30) | Laid out like Usage. The period stands in the header (Today, 7, 30 and 90 days, All; one chip with a sheet on a phone) and opens on 30 days. Four tiles (Spent, Worked, Chats, Pull requests with a result; on a narrow tile “with a result” stands under the number) with the previous period beside each, behind its “?” where a tile is too narrow for it, as on a phone; the tile pressed picks the chart under them, Spent by day and agent first, with Per day / Total and a table. Then By agent, What came out (pull requests, goals and chats, a bar each) beside Time per stage, and rows for Calls between agents (a grid over the list), Tools and connections and What agents read first. While loading, every block stands at its final size with its title, and neither a long legend nor an empty period changes a block's height. A day's tip and table name every agent, those the column draws as Others too. A failed refresh leaves the figures with their time and Retry, on the page and in an agent's panel. Pull requests takes the tile Goals reached had. Overrides the Results part of 2026-12-27 |
| 4 Teams | What an agent needs, its backups and its connections (user, 2026-12-30) | On top of the panel, one task with one button: title, a line per account (dot, name, connection or count, three lines then "and N more accounts") and whether it matters now; what stops the agent in a red box of its own. Sign in opens the connection and signs in under it, Show opens the window alone. On a team's page a backup's need is in the secondary text with an amber glyph. A backup's settings stand in a 320px card beside its row on hover, pinned by a press, in a bottom sheet on a phone: no page. Connections opens as a window from its row, as the next row says. "Loads: All / Only picked" is gone; an agent that has such a list keeps it, its switches change it, and no file is rewritten by itself (user, 2026-12-31). Overrides Backups and Tools as pages in the 2026-12-23 and 2026-12-27 rows above |
| 4 Teams | An agent's connections, its profiles in words (user, 2026-12-31; view A) | Bands: From Geniro, From the profiles, Not signed in on any profile (folded), and Off, and on no profile now (folded, only when there is one). A row: icon, name, where it is on and off in words, the button that fixes it, one switch for every profile that has it; a connection of several profiles is one row only when its address or command and all it is set up with match. Words: Every profile; All but X; All Claude; else names under their app; then "off on X"; a sign-in first; the exception is never cut. The opened row has a line and a switch a profile with its name there, why it is one row with Show apart, and Same as…. A menu beside the search narrows the list and its switches to one profile. The line over the list says whose switches these are: "Follows Ada's switches.", "Web Team's own switches. Use Ada's again.", or on the agent's page which teams have their own. The same window in a chat's Details; a plain chat keeps its own. On a phone it fills the screen, two lines a row, the names wrap. What a slow profile brings in under a mouse stands after the rows there until the mouse leaves; a profile that can't be read says so under the rows with Retry |
| 4 Teams | Improvements (user, 2026-12-30) | A page of its own beside Results, never in its place: its row stands right under Results and states how many suggestions wait, or nothing. Three blocks, How it is going, Suggested, and Applied, before and after. The period in the header is 30 days, 90 days or All and opens on 90 days. The four tiles (Pull requests sent back, Stages reopened, Cost of an accepted pull request, Goals proven) pick the chart by week, with a dashed line after each week suggestions were applied in and a column in outline for a week not over or with too little in it (one series is always neutral ink, so no hue tells them apart). One main action at a time: Review in chat while suggestions wait, else Analyze past chats…, and only Start analysis starts one. Before and after are numbers alone: no verdict, no colour of judgement, a dash or “Too few chats” before it, after it or yet where there is too little to compare, and a goal counts only when a check or the user closed it. Improve from past chats and the team's name in the chat of its analysis open this page; Analyze chat, System analysis and Save lessons stay where they are |
| 4 Projects | What a project changes (owner, 2026-12-23) | A dot in the project's colour on the card and the row, the team's value beside it, and Compare with team: one row per person, a reset for each and Reset all to team, both asking first. A reset puts back settings only; text under "Only in <project>" stays. A stored value equal to the team's is kept and not shown. The project's name, description, folder and key are in Project details behind the header's ⋯ |
| Settings, 4 Teams, 4 Projects | Where an explanation goes when it leaves the page (owner, 2026-12-17) | Behind a "?" after the group title or the label it explains (`SettingsGroup` `help`, `HelpHint`), opened by a press, a tap or keyboard focus — never a native tooltip alone, which a phone and a keyboard cannot reach. Overrides step 13's "a group title carries no ?" on every page: the team and project pages and Settings, where the 21 groups that explained themselves in the title's tooltip now say the same words behind the "?". `SettingsGroup` has no title tooltip (`hint`) any more. The step-11 mock and its pictures draw those group heads without the "?" and are built with it |
| 5 Knowledge and Stats, Settings | What Usage and Storage draw while their first read is on its way (user, 2027-01-01) | The page itself: real titles, switches, row and group names, grey bars only where figures go, and one spinner with words. Bars and spinner fade in after 150 ms; after 12 seconds the words say it is still going. A switch picked while loading stays picked. Usage opened again shows the figures last read, kept in memory only, and reads them anew. Replaces the block skeleton of steps 10 and 11. Pictures: `shots/step-10/loading-*.png`, `shots/step-11/loading-storage-*.png` |
| All screens | How a CLI is named in a row of chrome (owner, 2026-12-17) | By the capitalised short name the daemon publishes — Claude, Codex, Grok, Cursor — wherever the rest of a row is words (the chat list, the composer chip, calls, teams, tasks, the command center, Settings); never the wire id (`cursor-agent`) or a lowercase word. The same short name stands in the daemon's own sentences (a feature's unavailable reason, a notice, an error), capitalised; the display name (Cursor (legacy), Grok Build) is the heading of an agent picker's options, onboarding's agent cards, the Settings preview's caption and the hover title of Stats' By agent rows, and nowhere in a line of words. A vendor's own product name stays only where the user must find it in the vendor's screen (a Cursor team admin unifies the team with Grok Build). Every mock page draws it so; the reference pictures under `shots/` predate this and still show the lowercase word, which is built as the capitalised one |
| 2 Chats | A line of plugins above the composer shelf (owner, 2026-12-26) | One line over the shelf's chips for the plugins that carry a `summary`: name, figure, state and bars, drawn by Geniro; a press opens the plugin in the inspector. In the manager's chat it is one button per project, its colour dot, name and a check or how many plugins need a look, with no figures (owner, 2026-12-28). It keeps its height, swipes sideways when it does not fit and goes with the keyboard up. Differs from `sp-shelf.png`, which has no such line |
| 2 Chats | An agent's buttons above the composer shelf (owner, 2026-12-30) | A line of their own over the shelf's chips, on the Mac and on a phone, starting at the chips' left edge with no divider. One button is one chip with its whole label, on two lines where it does not fit; several are one chip, "N actions", whose list has every label whole. Differs from `sp-shelf.png`, which draws the button in the row after the links |
| 2 Chats | Skip on a question card (user, 2026-12-30) | A secondary button beside Next or Send answer, on the Mac and on a phone: the owner read the muted one as switched off. Differs from `desk-question-*.png`, `phone-question-dark.png`, `sp-question.png` and the step-5 question cards, which draw a muted Decline |
| 2 Chats | Don’t allow and Decline on a card (user, 2026-12-31) | The refusal beside the filled button is a secondary button, whatever its word, on the Mac and on a phone, on a card, a goal check in Details and an initiative’s plan change: the owner read the muted one as switched off. The red Decline of a plan card and a team card is not part of that decision: it is not muted, so it was left unchanged. Differs from the step-3 card mocks, which draw it muted or red |
| 1 Frame | The count in a main-menu row with no fold chevron (user, 2026-12-30) | It stands at the row's end, 8px from the edge as the icon is from the other; a row with a chevron keeps it before the chevron. Differs from `shots/step-7/menu-*.png`, where every count stands in one column |

### Settled by a newer decision or as implementation detail

- **Colour of states.** Step 13 (`ds-colour = meaning`) overrides step 1's "colour only for asking, failed and unread": completed is a green glyph, working is sky wherever a spinner or a working state is drawn (chat rows, the thread header, members, calls, the manager), failed is crimson. In the manager's feed green is only a chat that is Done now: the check of an answer given (You answered, You allowed, Answered for you, Sent as a message) is the grey of every other dealt-with event (user, 2027-01-02). Old drawings with grey spinners or the salmon red take their colour from the tokens.
- **The attention bar** (user rule 1) goes on every card that needs the user, question cards included, and replaces every coloured edge that follows a rounded corner: the 2px line along a project block's top, the stripe along a thread card's top, the left edge that bends with a card's radius. A project's colour is a dot in its block's header.
- **Hover on a clickable card** is a background tint only; the ring some step-5 and step-6 drawings show is not built.
- **Rules that a decision contradicts are rewritten in the same pull request:** the Progress window becomes an inspector tab (`inspector = tabs`); the command center keeps its state legend (the "no legend" rule is about project colours); an opened thread card hosts the chat without the agents panel (`cc-open-card = chat`); quick filters with counts (`kn-filters = quick`) stand visible; What's new is a centred dialog (`svc-whatsnew = dialog`), 500px since the list at the top of this file; `settings-group`, Memory entries and Storage follow step 11.
- **What's new kinds** are coloured (New sky, Improved green, Fixed violet) on the glyph and the dot, in the dialog and in Settings; the word stays ink. `set-changelog = plain` now means only "version sections without cards".
- **Stats.** Tokens in and out are `chart-3` (sky) and `chart-2` (green); a single series is `chart-1`, its hovered bar `foreground`; thread outcomes are green, neutral and crimson. Colours only through `stats/charts/chart-theme.tsx`. The KPI tile with a sparkline is one shared component, moved out of `teams/kpi-tile.tsx`.
- **Storage while it measures, in a narrow window** (chosen while building, not by the owner). The waiting rows of Can be freed break onto two lines as the measured rows do, where `shots/step-11/loading-storage-phone-*.png` draw one, so that with the rows those pictures show nothing moves when the figures arrive.
- **Knowledge.** "Search only" is derived in one place for the row tag and the document's meta line. Preview renders on a press, never live (256 KB must not re-render per key).
- **Tasks.** The task panel opens 420px wide and keeps its resize handle; on a phone a task is a full-screen page. Projects and tasks for a stand are created through its API (seeds make none).
- **Frame.** `TRAFFIC_LIGHT_INSET.y` is re-measured for the 38px bar. `windowBackground` in `shared/themes.ts` becomes the window surface (`#0d0d0d · #e9e9e9`). The `sidebarCollapsed` settings key is left in place, unused. The alert strip, its "N more" list and the "Open Storage" button on the low-disk alert are all part 1; the button shows only on the desktop, since Settings → Storage is hidden on a paired phone.
- **Service screens.** The onboarding choice keeps its stored value `graph`; only its wording changes.
- **Order.** The design-system card (shared components and rules) goes before part 1; part 1 before the rest; the row primitive is built once, by the design-system card.

## Implementation constraints already known

- Colours, radii and shadows only through tokens: values in `apps/ui/src/renderer/styles/themes/<id>.css`, mapped in `styles/global.css`; every theme file declares every token (`theme-tokens.spec.ts`).
- No remote fonts or assets in the renderer (Chromium lockdown); a new typeface ships inside the app bundle.
- Shared pieces go token -> primitive (`components/ui/`) -> shared component (`components/`) -> screen; every shared component has a story.
- The phone layout is the same renderer below `sm`, served over the LAN gateway (plain http, no secure-context APIs).
- User-facing changes update the feature's page under `docs/features/` and add a changelog fragment.

### Follow-up 2026-12-30 — a task opens as a page (user decision)

The owner asked for a task to open as its own page, as in Linear, and saw a popup because an older choice made it so. It replaces "The popup stays" of 2026-12-26 in part:

- **The popup stays, as a switch.** **Open in a popup** is a switch in **Display**, over **Task instructions…**, drawn like the filter's **What needs me**; it left the task's ⋯ menu. It is off for everyone, the choice kept before it moved included, and a phone has neither the switch nor the popup.
- **A task has an address**, `#/tasks/<project>/<task>` (and `#/initiatives/<project>/<initiative>`): a reload keeps it open, a link to it opens it, and an address of a card that is gone says "This task no longer exists" with the way back.
