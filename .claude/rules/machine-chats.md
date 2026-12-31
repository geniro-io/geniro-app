---
description: Chats of this Mac on a server of the user's own — who runs them, the copy kept here, which requests go there, what an unreachable machine changes — and how a server is set up and signed in
paths:
  - 'apps/daemon/src/v1/machine-chats/**'
  - 'apps/daemon/src/v1/machines/**'
  - 'apps/daemon/src/v1/machine-setup/**'
  - 'apps/daemon/src/v1/agents/adapters/**/*machine-login*'
  - 'apps/ui/src/main/machine-chats/**'
  - 'apps/ui/src/main/machine-code/**'
  - 'apps/ui/src/main/machines/**'
  - 'apps/ui/src/main/repository-source*'
  - 'apps/ui/src/renderer/folder-host*'
  - 'apps/ui/src/renderer/chats/agents-api-at*'
  - 'apps/ui/src/renderer/chats/bring-code*'
  - 'apps/ui/src/renderer/chats/machine-*'
  - 'apps/ui/src/renderer/chats/named-place*'
  - 'apps/ui/src/renderer/chats/place-select*'
  - 'apps/ui/src/renderer/chats/runs-on-row*'
  - 'apps/ui/src/renderer/chats/use-new-chat-place*'
---

# Chats on a machine of the user's own

A chat with `Run.location = 'machine:<id>'` runs on that machine. This Mac keeps a copy under the same run id and the same row numbers. For the user it is a chat like any other (user decision): no look, dialog, warning or setting of its own. What cannot be the same is hidden, never greyed with a story.

## Whose chat it is

- The machine's daemon is the only one that runs, continues, prices, names or reconciles it. The copy carries the machine's `profileId`, so every path that asks whose run it is leaves it alone (`apps/daemon/AGENTS.md` → _Whose runs these are_).
- Nobody on the event bus hears of a copied row or status by default: a subscriber that should says so (`agent-events.hearing.spec.ts`). The windows, the board that says what needs the user, the cards, the schedules and a program that follows the chat do.
- `MAC_FIELDS` (wire) and `KEPT_HERE` (stored) are what this Mac says of the chat: its place in the list, colour, notes, read marks, project, card and schedule. The rest is the machine's word. A new run column is put in one of the two lists, or it is overwritten by the next copy.
- The copy's rows are written by `MachineCopiesService` alone, a page in one transaction, over the machine's own numbers. A page asked twice adds nothing. A copy that failed is asked again while the machine answers, and an ending the copy brings is told on the bus as one heard live, so a card and a schedule settle. Rows written while the line was down reach a window as one `rows_missed` naming where they begin, told once the copy has them: a window hears a row as it is written or reads it, and never needs a reload.
- While a machine does not answer (`silentSinceOf`), no list, count or glyph says its chat works, and the composer takes nothing: a text put in a queue then would go later with no press (user decision). A path that keeps something to send later asks `machineLineOf` first.

## Where a run goes

- A chat's own place is `Run.location`: null is this Mac, `machine:<id>` a server. A project's is the same. A card's, an initiative's and a schedule's says more: null leaves it to what stands below, `'mac'` (`THIS_MAC_PLACE`) is the user's own choice of this Mac. `TaskWorkplaceService.locationOf` is the one reading of it: the press, the card or the schedule, the initiative, the saved agent, the project. `namedPlaceOf` in the renderer is its twin.
- A place of a machine that is gone stays named, so the start says so rather than running here. A machine that does not answer fails nothing: an approved start waits, a scheduled run is skipped with the reason, and neither counts as a failure.
- A start whose answer was lost may have begun (`isMachineSilence`). It is asked again under the id it was asked with, kept with what it was asked for (`MachineStart`, a schedule's in `ScheduleFire.askedRunId`), and is a skipped or failed one only once the machine says it has no such chat.
- What waits for one machine's first answer holds back nothing meant for another place (`StartsThere` in main).
- A slot of autopilot and the "previous run still works" of a schedule read what the copy last heard (`liveOnItsMachine`), as they read the live work of a chat here.

## Where a request goes

- `MachineChatsInterceptor` is the one place a request leaves for a machine, by the mark in `utils/chat-routes.ts`. Every route and socket event that can name a chat has one; a spec walks them all, so a new route without a mark fails it.
- A page is drawn from the copy. Its audio and video play from the copy too, or from the machine, a range at a time, while the copy lacks them (over 50 MB in all).
- A picture, page or file that only a silent machine holds stands as **Stored on <its name>** (`components/stored-on.ts`), and is read again once the machine answers.
- `act` is done there or refused with nothing written here. `read` falls back to the copy while the machine is silent. `both` is an archive, its undoing or a delete. The chat of a machine that was removed, or that deleted the chat, is put away here alone.
- Lessons are the Mac's alone: a chat with a `home` is never reflected on where it runs. The row of what came of it is written there and copied, like every row.
- What this Mac does with a chat by itself, with no request to pass on (a card run again, an archived chat past its days, stopped with its card, an old chat of a schedule or one the manager puts away, a flag put away with Got it, a team run a crash cut off, the work a finished card leaves), goes through `MachineActs.done` first, or `MachineActs.ask` where the machine's answer is needed. Calling `ChatService` or the executor on a copy writes nowhere or only here.
- The open cards of a copy stand in `ApprovalRegistry` among this Mac's own, put there from its rows by `CopiedCards` alone. Whoever shows, relays or answers a card reads that registry and never asks where the chat runs.
- A paired phone's request goes on as a phone's: the machine judges it by the same rights (`x-geniro-via`). Never send one as the owner's.
- What travels: the message with its files and those of the chat's card (`TravellingFiles`, for every text that leaves for the machine; a path the user only typed stays as typed), the saved agent or team as this Mac resolved it, the project's instructions, the settings of the start, the code of the folder. Never an account folder. Memory, knowledge, the CLIs' own files and MCP servers do not travel with a chat: they are kept in step for the whole machine (`machine-sync.md`), and a chat waits a moment for that before it starts. Sign-ins go once, when the machine is set up.
- What is attached is a record, never a path found in the words: a file picked or pasted before the machine was chosen is one of the draft (`ParkedDraft.files`, kept through a reload, gone with its path from the text) and is copied into this Mac's uploads as the message goes, one pasted into a card's description is one of the card's files; the text only says where it stands. The record is the message's own: nothing one draft attached goes with another.

## The folder

- A chat works on the code its folder here holds: unpushed commits and uncommitted changes with it (user decision: it is as a chat on this Mac). A card or a schedule with a copy of its own starts from the base a copy here would (`serverBaseOf`), and takes nothing uncommitted. The daemon decides which (`freshCopy`), and no client names a commit or an address.
- Main of both sides runs the git, a daemon never does. This Mac's daemon asks its own main at `CodeDoor` (`machine-code/code-door.ts`), a loopback port that lets in only who shows the main token. What travels is one git bundle without what the other side has, in pieces over the owner's bridge (`MACHINE_IPC`).
- Nothing of the user's repository changes when a chat is sent: snapshots are made in a `CodeStore` beside it, with an index of its own. The machine clones the repository where it may, and else makes the project from what was sent. Two projects of one name never share a folder.
- Files of settings and keys (`isLocalFile`, and what `.worktreeinclude` names) are never part of a snapshot, in either direction. They go beside it, and only for a project the user allowed (`Settings.machineFiles`: one answer for every server and for later files, which the question says). The machine notes which it was given (`settingsFiles` in `worktrees.json`) and leaves those out of what it commits or sends back, whatever git ignores by then; an agent that commits one on purpose is told not to, and Bring refuses such commits until the file is out of them. A file in the index that the last commit has not got is one of them too (`uncommittedLocalFiles`): staging says nothing of where it may go. The folder of a finished chat stays while one of them stands there other than as it was laid (`settingsMarks`), since nothing else holds that text. Whatever stays is named: to the agent there in its instructions, to the user in the answer. A paired phone hears their names, and answers for them, only in a folder a chat was started in, here or for a server (`isThreadFolder`); a project's folder proves nothing, since a phone can save any path as one.
- `neverSentOf` (`key-files.ts`) is the one list of what no answer lets go: the agent apps' sign-in files (`signInFiles` of each descriptor), the user's keys, Geniro's data. It holds for the snapshot, the settings files and the commits of a bundle, asked by every path they put a file at, which is refused rather than sent with one. A folder that is one of these places starts no chat elsewhere.
- A paired device refused the names of a folder's settings files (`isThreadFolder`) is told before the start that nothing was checked and that the agent starts without any there may be. The words are the same whether the folder holds such files or not.
- Bringing back is the user's press alone. It never touches HEAD, the index, or a branch the user made or moved, and writes only into the very folder the chat was started in (`checkoutIdOf`), never another at its path. The folder gets a three-way merge between the part of the chat it has (`taken`), the folder now and the chat's folder now; a path that cannot be both stays the user's, is named, and is offered again by the next press.
- `writeUnits` is the one place that writes into a folder of the user's: a file at a time, only while it is what was read, a new one never over anything. A file is never written over: the one that stands there is moved aside, looked at where it lies, and only then does the new one take the free place; what was saved until that moment stays, and what is written into the old one later is kept beside. What belongs together (both ends of a rename, a file that gives way to a folder, two spellings of one name) is one unit, made whole or left whole. What is about to happen is noted down first, so Undo works after a press that was cut off; Undo returns only files that are still exactly as Bring left them, and stays on offer for what it could not write. An original set aside for a moment is never deleted: it goes back to its place, or, where somebody wrote something else meanwhile, into `.geniro-kept-<chat>` beside it, which the answer names. After a cut-off the next press begins by putting it back.
- The machine's main process cuts the chat's worktree (`chat-place.ts`, owner `chat` in `worktrees.json`) and collects it by the rules of any worktree.
- Whose git answers is `FolderHost` (`renderer/folder-host.ts`), whose CLI is `agentsApiAt`. Code about a chat's folder never calls `window.geniro`'s git itself: the same path may exist on this Mac, whose own reader of a thread's changes (`main/thread-changes.ts`) refuses a chat that works elsewhere. `FOLDER_METHODS` is all a machine is asked, and each only reads its folder. A pull request stands on the internet: every place reads and merges it under this Mac's login, as for any chat. Following one (its checks, its news to the agent, the chat's switch) is the machine's, where the agent is woken: `PullRequestFollowsController` goes there, a merge pressed on this Mac included.

## What its agent asks of this Mac

- Some of what an agent uses belongs to the Geniro its chat was started from: the board, the saved chats, the other threads, the saved agents, the browser. The machine asks that Geniro through `HomeAsks` (`v1/machines/`), over the socket the Mac holds, and the service that owns the matter answers with the very code a chat of this Mac is served by. `Run.home` says which chat has another home; one without goes its own way.
- Nothing asked may write a row of the chat: its rows are the machine's. A tool that writes one does that part where it runs and asks the rest (`ThreadDeliveryService.send`). `HOME_TOOLS` lists the tools that write none, and a new tool about the board, the threads or the saved chats goes there. What an agent says of its card with `update_task` is never lost: `KeptReports` keeps it on the machine while the Mac is away and writes it in order once it is back. The Mac does what comes under one `once` a single time, noted with the change itself in one transaction (`board_receipts`), and a late report moves only a card still in progress.
- A card that changes what its Geniro keeps (`HOME_CARD_TOOLS`: a setting, a project, a schedule, a team, a plugin) is prepared, approved and written by the Mac (`HomeCards` there, `HomeCardsKeeper` here); the row alone is the machine's. The Mac writes only what it checked itself, only if the row shows exactly that, and only on a press that passed this Mac: a yes said on the machine counts for nothing, and its own window offers none. A new card of this kind joins the set and gets a keeper.
- A page is shared by the Mac, from its copy of it, by its own switch and login. An agent that waits for a sign-in is woken where it runs (`MachineActs.ask` `wake`).
- Which connections a member runs without is asked of the Mac before each turn (`RunTeamService.connectionSwitchesOf`), whose saved agent or team says it; the run's own copy keeps the last answer for while the Mac is away, member by member, and an answer older than a switch pressed since changes nothing. The library of the machine is never read for a chat with another home.
- The machine says who asks and what, never what they may: the Mac judges it by its own records (`HomeDoor`, `ChatPermits`). It answers for a chat it started on that very machine, not one it only brought into its list or put away, and for a member and a call its copy of the chat knows. The caller key, the member's name and the sender's kind are worked out here.
- A browser operation is let through by name (`HOME_OPS`), never one that reads a folder or draws a page of the daemon, and a new site by the user's own answer that passed through this Mac, or for a member they put in Auto here (`MachineState.unattended`: the start, and a mode changed from this Mac). What the machine says was allowed counts for nothing: it hears `BROWSER_HOST_UNAPPROVED` and raises the card again. A saved agent called into the chat later is asked about.
- A path in what the agent says is the machine's, and one in what it hears is the Mac's. A picture of a report is fetched from there (`MachineActs.file`), only from the chat's folder and the scratch folders; the files of a card go there with `get_task`.
- A Mac that is not connected gets ten seconds to come, then the agent is told and goes on. One lost midway is said to have maybe done it.

## Chats of the machine's own window

- A chat with no `home` that the user began there is copied like any other (`MachineOwnChats`), with no folder of this Mac: nothing to bring back, no project. Another Mac's chats and the app's own are left out. It is asked for with each connection and when the machine tells of a chat unknown here. One whose copy the user removed from this Mac alone is noted (`RemovedCopy`) and not copied again.

## Setting a machine up

- `MachineSetup` (`v1/machine-setup/`) gets a machine ready once it answers: the agent apps this Mac has, the git name, the clock and language, the sign-ins. It holds the order alone and names no agent. What stands there is asked each time, so nothing is done twice, and a step cut off goes on after the next connection.
- One sign-in is one `MachineLogin` in the folder of its CLI, the same class on both ends: `offer` and `grant` on the Mac, the rest on the machine. A CLI without one says why (`{ unavailableReason }` of `machineLogin()`), and is signed in to on each machine. A new CLI brings its own and changes nothing else.
- A sign-in made on the machine itself wins, and the machine judges that as it takes one, not the Mac from what it read before: nothing is given to that agent there again, and neither a token of the Mac's nor one the service was started with reaches its processes. On the Mac `launch()` adds nothing to any process.
- What a machine was given is erased only with its last Mac, and its own main decides that (`Joining.remove`), the one that knows who is let in: a Mac asks for its own removal and nothing else, and the daemon takes an erase from its main alone. A sign-in erased there whose vendor did not confirm the end is kept as a record with no secret, on the server (`unended-sign-ins.json`) and on the Mac (`Settings.unendedSignIns`), until its owner says Done. So is one that a sign-in of the owner's own replaced. Where the owner ends it by hand is each `MachineLogin`'s own `vendor`.
- What a machine holds is changed one step after another (`MachineLogin.inOrder`): a sign-in being taken or renewed ends before it is taken back. A grant names the term it was asked for in, and taking all back begins a new one, so a late grant is refused. The Mac ends a grant that reached no machine (`discard`).
- What is written into a program there (`gh`) is marked as Geniro's before it is written, and only that is erased.
- The links that say where sign-ins go come from main alone (`MainOnlyGuard`), never from a window. A page a machine names is opened only when it stands on its CLI's `loginHosts`, and by way of a page of Geniro's own (`browser-return.ts`): the system's opener and the steps on screen never get the vendor's address. How a sign-in ended is the CLI's word, not the browser's.
- A paired device signs an agent in from a chat there (user decision: a phone is the user), on that machine alone: the CLI is started without its loopback, so the vendor's own page and its code finish it on any device (`throughDevice`, `sign-in-from-device.ts`). The sign-in for every server and the window in Settings stay the Mac's.
- Every way a sign-in can stand is on the row: done, waiting for the user, failed with its reason, or not used on this Mac either. A reason stays until the next press. A full pass clears a reason only of a sign-in it finds made. No browser is ever opened unasked: a sign-in that needs one waits for a press, on every server anew where the vendor makes one per server (`MachineLogin.everyServer`).
- Sign-ins have no order and none is required. A machine is ready once Geniro's own steps are done and one agent is signed in there; a sign-in nobody made asks for nothing, only one that ended or ends soon does. That is counted in `progressOf` (`use-machine-setups.ts`) alone. Which agents were ever signed in there, and which the user left out since, is in `machine-sign-ins.json` (`SeenSignIns`).
- On a stand no installer, `gh`, browser or vendor is reached unless `GENIRO_STAND_VENDORS` names a folder of fakes (`machines/utils/stand-vendors.ts`).

## The connection

- Main holds the tunnels and the sessions and tells the daemon which machines there are and how each stands (`PUT /v1/machines/links`, in memory). The daemon keeps no address and stores no session.
- One boundary on each side: `MachineClient` and `MachineLinks` in the daemon, `MachinesService` in main. Code beyond them knows a machine by its id, name and state, never that it is SSH (`MachineProvider`).
- The formats of both sides are twins with a number (`MACHINE_EXCHANGE_FORMAT`). A change an older machine would misread raises it, and the machine reads **Needs update**.
