# A local stand (macOS)

A worktree's own Electron app and daemon on a scratch profile, beside the installed Geniro. Each script prints its options with no arguments; this file holds what they do not say.

```bash
node scripts/stand/boot.mjs <worktree> [options]                          # prints one JSON line: launchId, pids, ports, profile, …
node scripts/stand/cdp.mjs <launch id> <command> [then <command> …]
node scripts/stand/phone.mjs start --launch <stand launch id> [--width 390|360]
node scripts/stand/phone.mjs stop <pid> [--dry-run]
node scripts/stand/stop.mjs <worktree> [--launch <id>] [--dry-run]
```

## Launch ids

- Every start records its launch id with the pid, start time and browser id of the process on its CDP port, and the address of the app's own window (the dev server's, or the built or bundled `renderer/index.html`), so a local page opened beside it is not taken for it. `cdp.mjs`, `shoot.mjs`, `phone.mjs` and `stop.mjs --launch` check all of it, and the page's own proof, before every command, and refuse a mismatch before anything is sent. A port is never proof: stands of other sessions take the same slots (daemon 47625+10k, CDP 9333+10k; `boot.mjs` takes the lowest free one).
- A boot claims its slot before it builds (`$TMPDIR/geniro-stands/claims.db`: the owner's pid and start time), so boots started together take different ones. It keeps the claim until the stand is up, or until everything a failed start left is stopped; a running stand's app holds it from then on. A dead owner's claim is taken over. A port another process takes meanwhile moves the boot to the next free slot, or with `--slot` fails it naming the holder.
- A worktree has one boot or stand at a time: a second boot is refused while the first is starting, running or cleaning up after itself.
- `stop.mjs` refuses the main checkout and any path that is not a linked worktree, and signals only the processes the worktree's stand started (recorded at boot, carrying its profile in their environment, or orphans naming its profile's database) and their children, never its caller, an agent CLI or anything under `/Applications`; anything else in the worktree is listed and left running, and a profile another worktree's running stand holds is left to that stand. While a boot is still starting and there is nothing to stop yet, it says so and signals nothing. It looks again until nothing new appears, so a daemon the closing app restarts goes too. `--launch` narrows it to what that launch started; a plain stop is for leftovers. A stopped or failed launch id stays refused.

## The profile

- It lives under `$TMPDIR/geniro-stands/`, never the real one; `--profile` elsewhere is refused. Onboarding, the Geniro guide, the MCP migration offer and the practice offer are already put away.
- Every process runs under its own HOME (`<profile>/home`), so the daemon and every agent CLI see only the MCP servers of that folder, never the Mac's. This hides config; it is no sandbox. Its keychain is its own too, made at the boot, unless `--real-agents` links the Mac's.
- **No real agent starts by default.** A message, Move stage or Run now that a person presses starts the run's agent, and a team's lead starts its members, so `boot.mjs` pins every agent CLI to a stub that fails each turn with `Geniro stand: real agents are off`. `--real-agents` leaves them real, links the Mac's Keychain folder and codex login into the stand's home (writes through those links reach the real stores), and spends the user's own account: press nothing that sends a turn but a throwaway chat with a minimal message.
- The daemon runs with `GENIRO_STAND=1`: it continues or wakes no run after a stop, the autopilot starts no card, no schedule fires by itself, no monitor is restored, and every run of a database it did not create is read-only. `--no-stand-mode` drops that, to check what a real profile does; the agent CLIs stay stubbed there too, or continued runs, the autopilot and schedules would start real agents by themselves.
- Headless by default: no window, no Dock icon, no focus taken, yet the page paints and answers every `cdp.mjs` command. A packaged app (`--app`) ignores headless and never passes `GENIRO_STAND` to its daemon.

## Driving it without false results

- Take screenshots only with `cdp.mjs shot`, never `screencapture` by coordinates, which can take another app's window. The in-app browser's page is a native view and comes out blank in a renderer shot: shoot its own target (`tab <n> shot`).
- Press and type with `click`, `text-click` and `type`, never with `element.click()` or a value set in `eval`: a screen you left stays mounted under a hidden wrapper, and a scripted press reaches its controls. Limit every `eval` query to what is visible (`checkVisibility()`).
- `width`, `phone` and `cpu` last one call. Open a phone sheet and drive it in one `then` chain, or the next call goes back to the desktop size under it; `wait` for its slide before a shot or a measurement.
- A transcript follows its last message, so a `scrollTop` you set is rolled back. Scroll it with a wheel event over it (`raw Input.dispatchMouseEvent '{"type":"mouseWheel","x":…,"y":…,"deltaX":0,"deltaY":-900}'`), or seed a chat whose last message shows what you need.
- A dev stand's Vite serves the working tree, uncommitted edits included. The daemon and the main process run what the boot built: after `pnpm --filter @geniro/daemon build` call `window.geniro.restartDaemon()`, after a main-process change boot again.
- The folder picker is a native dialog, so start runs over REST with the address and token of `daemonJson`. `POST /v1/chats` only creates a chat, `firstMessage` included; `POST /v1/chats/<id>/messages` starts the turn. `POST /v1/teams/<slug>/runs` starts a team's run, `POST /v1/teams/runs/<id>/messages` writes to it.
- An agent that must stay busy waits for a file (`until [ -f <file> ]; do sleep 2; done`), as the seeds do, so you end it with `touch`.
- On a `--headed` stand a covered window delivers no `scroll` events and throttles `ResizeObserver`: check that `document.visibilityState` is `visible` before you measure.

## Dictation

- `GENIRO_STAND_VENDORS=<folder>` before `boot.mjs` gives the setup of a server its fakes: programs `gh`, `glab` and `open`, and a file `openai` with the origin that plays OpenAI. Without it a stand installs no agent on a server and reaches no `gh`, `glab`, browser or OpenAI. `scripts/remote-stand/fake-vendors.mjs` writes such a folder.
- `GENIRO_FAKE_MICROPHONE=<file.wav>%noloop` before `boot.mjs` plays a 16-bit PCM WAV as the microphone each time a recording starts; `denied` is macOS refusing it. Without it a stand is refused too: it never asks macOS for the user's own microphone.
- `node scripts/fetch-search-model.mjs --model speech --serve` serves the speech model from this Mac; boot with the `GENIRO_SPEECH_MODEL_URL` it prints and press Download in the app.

## The paired phone

- It needs a stand booted with `--remote-access` and `--built` or `--app`: a dev stand's gateway answers the phone page 403.
- Read the pairing code with `cdp.mjs <stand launch id> eval "window.geniro.getRemoteAccess().then(a => a.pairingCode)"`, then start every `cdp.mjs` call with the `drive` that `phone.mjs` printed.
- A Chrome started by hand or from a script needs the two Keychain flags (root `AGENTS.md` → _A local stand_); `BROWSER_KEYCHAIN_FLAGS` in `lib.mjs` is their one list.

## Linear and Jira

- `node scripts/stand/fake-tracker.mjs start` serves both on loopback, sign-in included, and prints `{"port","pid","env"}`; `--many` gives more issues than one list holds. Boot the stand with that `env` in `GENIRO_STAND_TRACKERS`, seed `linked-tasks`, and Connect opens the fake sign-in. A stand without it knows no tracker address but the real ones: press Connect on none.
- Its other commands change what it answers: an issue renamed, rewritten, moved or deleted, a tracker or one of its tools silent (`silence RetrieveEntities`) or failing (`fail`), fields left out (`omit jira status,labels`), sign-ins ended, and `log`, every tool call so far. Run it without arguments for the list.
- `Connect` and Sign in open the Mac's browser: replace `window.open` first (`cdp.mjs <launch id> eval`) and load the address with `curl -L`.
- The list to bring in from the CLIs is read from the stand's own home: write `<profile>/home/.claude.json` with `{"mcpServers":{"linear":{"type":"http","url":"https://mcp.linear.app/mcp"},"jira":{"type":"http","url":"https://mcp.atlassian.com/v1/mcp/authv2"}}}`, reload, then Agents → MCP servers → **Bring in…**; **Hide** moves a row under **Hidden**. Listing contacts nobody, but never press **Bring in** on a row there: it goes to the real address.
- An agent's own MCP servers: Connect both trackers, then Agents → an agent → **MCP servers** → **2 MCP servers**. The CLIs are stubs, so the window also says it couldn't list the CLI's own.

## Seeds

`boot.mjs --seed <list>`, or without a stand:

```bash
GENIRO_USER_DATA="$HOME/Library/Application Support/Geniro-dev" GENIRO_SEED_SCENARIOS=<list> \
  pnpm --filter @geniro/daemon seed
```

No list writes the default fixtures; `all` is every scenario but `readme`, `team-analysis-runs`, `many-changes`, `team-results`, `plugins` and the `manager-*` ones. An unknown name prints the known ones. The rules a seeder follows are in `.claude/rules/daemon-seeding.md`.

| Scenario                                                                         | For                                                                                                                              |
| -------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `rich-thread`                                                                    | every transcript element in one thread                                                                                           |
| `long-transcript`, `long-rich-chat`, `busy-team-thread`, `large-team-transcript` | long histories: scrolling, the way back to the list; `long-rich-chat` is past one page of formatted answers                      |
| `picture-thread`                                                                 | thirty rounds of heavy pictures in text, screenshots, attachments and galleries: what opening a thread reads                     |
| `long-lists`                                                                     | the lists that fold                                                                                                              |
| `waiting-question`, `waiting-questions`, `question-above-page`, `pinned-cards`   | cards that wait, the dock above the composer                                                                                     |
| `tall-cards`                                                                     | cards taller than a phone's screen: a question with pictures, a long one (a page attached to each), a long plan                  |
| `chat-cards`, `artifact-looks`, `file-links`                                     | cards, published pages, the file viewer                                                                                          |
| `goal-checks`                                                                    | goals Geniro checks: every state of a check, the cards a goal raises, goals only you confirm; its commands really run            |
| `relay-thread`                                                                   | a hand-off row and the three run-level turn ends                                                                                 |
| `unsent-answers`                                                                 | team answers marked Not sent, for the reviewer, the lead and nobody known; Resend needs `--real-agents`                          |
| `waterfall-figures`, `pool-big-figures`                                          | the run waterfall; the widest call-row figures, for 360px                                                                        |
| `inbox-cards`, `crowded-threads`, `command-center`, `command-center-feed`        | the Inbox's states, a long threads list, the manager chat (name the feed before `command-center`)                                |
| `many-changes`                                                                   | a thread of eleven worktrees and seventeen pull requests, thousands of files, for the changes chip and review; not in `all`      |
| `board-states`, `changes-by-pr`, `agent-authored`                                | the board, the review screen's roots, what agents wrote                                                                          |
| `team-analysis-runs`                                                             | one team for its Improvements page: suggestions waiting, four applied days, and 140 chats, an analysis's run limit; beside it a team whose figures are counted by hand, one per other state of an analysis, and an Edit by chatting chat |
| `team-results`                                                                   | one team with four months of chats, for its Results page: every period, removed agents and a removed stage                       |
| `epics`                                                                          | the board of one project: every type, an epic in every phase you act on, a thread of every state, a stopped and an empty project |
| `saved-agents`                                                                   | saved agents, teams made of them and four projects, each on a team of its own based on the shared one                            |
| `linked-tasks`                                                                   | cards linked to issues of Linear: fresh, old, not found, a long key, done, in an epic; cards an agent filed; an empty project   |
| `chat-agents`                                                                    | agents under chats in the list: every state of a row, one, four and twelve of them, three start cards                           |
| `manager-starts`, `manager-starts-asking`, `manager-empty`                       | the manager chat with the threads it started, one state per row; the same with a Start card still standing; a manager nobody has written to. Seed one alone, with no fixtures beside it; not in `all`|
| `readme`                                                                         | the world of the README, `docs/features/` and LinkedIn screenshots, with no fixtures beside it; re-seed over it with `--fresh`   |

- `plugins` seeds two projects with a plugin in each state: its page, its summary line, a failing command, one waiting for a review, one that writes to the manager (open the Manager, then Check now), and a card that waits with the tools of its agent step. Their commands really run; no schedule fires on a stand.
- `node scripts/stand/plugin-probe.mjs <stand launch id> [--phone <phone launch id>]` lists what a plugin's page reaches, open and shut, on the desktop and the phone, beside a control browser that must reach every target. Run it after an Electron upgrade.
- Live states need a running daemon. `command-center` writes a stub claude into the profile that plays one behaviour per prompt (`STAND_STUB_PROMPTS` in `apps/daemon/src/db/seeders/stand-scenarios.seeder.ts`: sub-agents, team calls in each state, monitors, outcomes, a usage limit, a streaming thread): start one with `POST /v1/chats` and then that message, or with `POST /v1/teams/:slug/runs`, or with `--seed command-center,working-subagents`, `working-team` or `working-terminals`.
- The stub claude also plays a manager chat: a message with `start one chat`, `start two chats` or `start three chats` (lower case) makes it call `start_thread` that many times in the `Shop website` project, so it needs a `manager-*` scenario. `merge it yourselves` with handles in the same paragraph ("t5 and t22: merge it yourselves. Take the recommended answers.") passes the user's message on to those chats as their permission with `tell_threads`, and `take my permission back` ends it. `stand:ask-to-merge` sent to one of them (with `--delete` for another wording) raises a merge card, which that permission gives back to its chat.
- `stand:ask-again` sent to a chat makes the stub ask one question; ask something back (words with a `?` or "explain") and the same question comes back with the stub's reply, as often as you ask (`stand:ask-again --long` for a long one). An option or any other words end it.
- A chat started with `stand:background-subagent` takes a **Reply** from the Manager in three turns: an acknowledgement, five seconds later a report of other work, and after five more the answer, named with `reply_to`. Only the last may show as **Answered you**.
- `manager-starts` and `manager-starts-asking` cannot seed a command that still runs or a permission still asked, so once the stand is up the boot sends a stub turn to three of their chats (`MANAGER_STARTS_TURNS` in `lib.mjs`) and names them in `managerTurns`; `touch` its `stopFile` to end the commands.
- `working-threads` starts real turns, so it needs `--real-agents` unless a seed stubs that agent.

## README and brand images

```bash
node scripts/stand/boot.mjs <worktree> --seed readme
node scripts/brand/shoot.mjs <launch id>      # docs/screenshots and docs/brand/linkedin/shots
node scripts/brand/render.mjs                 # slides, carousel PDF and covers into docs/brand/linkedin/out
```

The templates are `docs/brand/linkedin/slide.html`, drawn once per entry of `slides.json`, and the shared `brand.css`. A new slide is a new entry.
