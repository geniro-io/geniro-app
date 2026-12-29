---
description: Chats of this Mac on a server of the user's own — who runs them, the copy kept here, which requests go there, what an unreachable machine changes — and how a server is set up and signed in
paths:
  - 'apps/daemon/src/v1/machine-chats/**'
  - 'apps/daemon/src/v1/machines/**'
  - 'apps/daemon/src/v1/machine-setup/**'
  - 'apps/daemon/src/v1/agents/adapters/**/*machine-login*'
  - 'apps/ui/src/main/machine-chats/**'
  - 'apps/ui/src/main/machines/**'
  - 'apps/ui/src/main/repository-source*'
  - 'apps/ui/src/renderer/folder-host*'
  - 'apps/ui/src/renderer/chats/agents-api-at*'
  - 'apps/ui/src/renderer/chats/machine-*'
  - 'apps/ui/src/renderer/chats/runs-on-row*'
  - 'apps/ui/src/renderer/chats/use-new-chat-place*'
---

# Chats on a machine of the user's own

A chat with `Run.location = 'machine:<id>'` runs on that machine. This Mac keeps a copy under the same run id and the same row numbers. For the user it is a chat like any other (user decision): no look, dialog, warning or setting of its own. What cannot be the same is hidden, never greyed with a story.

## Whose chat it is

- The machine's daemon is the only one that runs, continues, prices, names or reconciles it. The copy carries the machine's `profileId`, so every path that asks whose run it is leaves it alone (`apps/daemon/AGENTS.md` → _Whose runs these are_).
- Nobody on the event bus hears of a copied row or status by default: a subscriber that should says so (`agent-events.hearing.spec.ts`). The windows, the board that says what needs the user, the cards, the schedules and a program that follows the chat do.
- `MAC_FIELDS` (wire) and `KEPT_HERE` (stored) are what this Mac says of the chat: its place in the list, colour, notes, read marks, project, card and schedule. The rest is the machine's word. A new run column is put in one of the two lists, or it is overwritten by the next copy.
- The copy's rows are written by `MachineCopiesService` alone, a page in one transaction, over the machine's own numbers. A page asked twice adds nothing. A copy that failed is asked again while the machine answers, and an ending the copy brings is told on the bus as one heard live, so a card and a schedule settle.

## Where a request goes

- `MachineChatsInterceptor` is the one place a request leaves for a machine, by the mark in `utils/chat-routes.ts`. Every route and socket event that can name a chat has one; a spec walks them all, so a new route without a mark fails it.
- A page is drawn from the copy. Its audio and video play from the copy too, or from the machine, a range at a time, while the copy lacks them (over 50 MB in all).
- A picture, page or file that only a silent machine holds stands as **Stored on <its name>** (`components/stored-on.ts`), and is read again once the machine answers.
- `act` is done there or refused with nothing written here. `read` falls back to the copy while the machine is silent. `both` is an archive, its undoing or a delete. The chat of a machine that was removed, or that deleted the chat, is put away here alone.
- What this Mac does with a chat by itself, with no request to pass on (a card run again, stopped with its card, an old chat of a schedule or one the manager puts away), goes through `MachineActs.done` first, or `MachineActs.ask` where the machine's answer is needed. Calling `ChatService` or the executor on a copy writes nowhere or only here.
- A paired phone's request goes on as a phone's: the machine judges it by the same rights (`x-geniro-via`). Never send one as the owner's.
- What travels: the message with its files, the saved agent or team as this Mac resolved it, the project's instructions, the settings of the start. Never an account folder, a key, an MCP server or its switch, memory or knowledge. Sign-ins go once, when the machine is set up, never with a chat.

## The folder

- The machine gets the code itself, from the repository the folder calls `origin`, with its own access to it. Nothing is pushed for the user: a branch `origin` does not have whole is refused before anything is made. Work not committed is not told of.
- Its main process, never its daemon, clones and cuts the chat's worktree (`chat-place.ts`, owner `chat` in `worktrees.json`) and collects it by the rules of any worktree.
- Whose git answers is `FolderHost` (`renderer/folder-host.ts`), whose CLI is `agentsApiAt`. Code about a chat's folder never calls `window.geniro`'s git itself: the same path may exist on this Mac. `FOLDER_METHODS` is all a machine is asked, and each only reads: the folder, and the pull requests of a chat, which are read with the login they were opened with. A list over several chats asks each one's own machine (`use-thread-pull-requests.ts`) and keeps the answers apart. Merge is this Mac's own press, under this Mac's login.

## Setting a machine up

- `MachineSetup` (`v1/machine-setup/`) gets a machine ready once it answers: the agent apps this Mac has, the git name, the clock and language, the sign-ins. It holds the order alone and names no agent. What stands there is asked each time, so nothing is done twice, and a step cut off goes on after the next connection.
- One sign-in is one `MachineLogin` in the folder of its CLI, the same class on both ends: `offer` and `grant` on the Mac, the rest on the machine. A CLI without one says why (`{ unavailableReason }` of `machineLogin()`), and is signed in to on each machine. A new CLI brings its own and changes nothing else.
- A sign-in made on the machine itself wins, and the machine judges that as it takes one, not the Mac from what it read before: nothing is given to that agent there again, and neither a token of the Mac's nor one the service was started with reaches its processes. On the Mac `launch()` adds nothing to any process.
- What a machine holds is changed one step after another (`MachineLogin.inOrder`): a sign-in being taken or renewed ends before it is taken back. A grant names the term it was asked for in, and taking all back begins a new one, so a late grant is refused. The Mac ends a grant that reached no machine (`discard`).
- What is written into a program there (`gh`) is marked as Geniro's before it is written, and only that is erased.
- The links that say where sign-ins go come from main alone (`MainOnlyGuard`), never from a window. A page a machine names is opened only when it stands on its CLI's `loginHosts`, and by way of a page of Geniro's own (`browser-return.ts`): the system's opener and the steps on screen never get the vendor's address. How a sign-in ended is the CLI's word, not the browser's.
- Every way a sign-in can stand is on the row: done, waiting for the user, failed with its reason, or not used on this Mac either. A reason stays until the next press. A browser is opened unasked only for a sign-in the user already approved once, and one that was not finished waits for a press.
- On a stand no installer, `gh`, browser or vendor is reached unless `GENIRO_STAND_VENDORS` names a folder of fakes (`machines/utils/stand-vendors.ts`).

## The connection

- Main holds the tunnels and the sessions and tells the daemon which machines there are and how each stands (`PUT /v1/machines/links`, in memory). The daemon keeps no address and stores no session.
- One boundary on each side: `MachineClient` and `MachineLinks` in the daemon, `MachinesService` in main. Code beyond them knows a machine by its id, name and state, never that it is SSH (`MachineProvider`).
- The formats of both sides are twins with a number (`MACHINE_EXCHANGE_FORMAT`). A change an older machine would misread raises it, and the machine reads **Needs update**.
