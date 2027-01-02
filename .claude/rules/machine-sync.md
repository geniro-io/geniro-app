---
description: What this Mac shares with a server of the user's own — memory, knowledge, the CLIs' own files, MCP servers and keys — and how both sides stay in step
paths:
  - 'apps/daemon/src/v1/machine-sync/**'
  - 'apps/daemon/src/v1/machines/adapters/synced-part*'
  - 'apps/daemon/src/v1/machines/services/run-homes*'
  - 'apps/daemon/src/v1/agents/adapters/**/*own-files*'
  - 'apps/daemon/src/v1/mcp-registry/**/mcp-travel*'
---

# What a server shares with this Mac

A chat on a server works with what a chat on the Mac works with (user decision): it goes by itself, all at once, the keys of MCP servers too, with no question. Only the setup window says what is there and where the two differ. Which chats and what a connection is: `machine-chats.md`.

## One kind of data is one part

- A `SyncedPart` is one kind of data, the same class on both ends: `read`, `take` and `erase` on the server, `answer` and `onChanged` on the Mac. `MachineSync` (the Mac) and `SyncIntake` (the server) know the order and name no part. A new kind is a new class in `PARTS` and changes nothing else.
- The server says what it has, the Mac merges and answers with what to give. The Mac alone decides, so a lost answer is asked again and doubles nothing. The base of every merge is the mark of what the Mac last gave, kept on the server.
- A look at the Mac's side is asked for by the part that changed; all parts are looked at when a machine connects, before a chat starts there and every ten minutes. A part whose state there ends by itself (a token, a plugin being installed) names when to look `again`.
- What does not go or stands differently there is one line in `stayed`, with its reason. Nothing is left out in silence. A look that gave something looks once more, so a line says what stands there, never what was sent; a chat that starts before all came says what is missing.

## Whose it is on the server

- Every Mac has a home of its own there, by its Geniro id: `homes/<id>.db`, an SQLite store run by the same `MemoryService` and `KnowledgeService`. A run a Mac started carries its home and its project there (`RunHomes`), and its tools, index and instructions read that home alone: never the server's own memory, nor another Mac's. Code that reads memory, knowledge or the registry for a run asks `ofRun(runId)`.
- Only what a chat there may see goes: global entries, and those of a project or team once a chat of it is on that server.
- What chats there wrote is never lost with a removal: the Mac takes one last look before it goes, and what it has not confirmed by then (`unreturned`) keeps the store, put away as `homes/<id>.db.left` until that Mac is let in again. From the first step of a removal its chats there write nothing more.
- A Mac that was let go ends first what its user allowed chats there, by who gave it and not by whose chat it is (`SyncIntake.endPermissions`): it can no longer say so itself. Then it loses its home, and only its own: main names whose access ended (`x-geniro-access`, which the gateway sets and no client may), `DELETE /v1/machine-sync/homes?access=` under `MainOnlyGuard`.

## Memory and knowledge

- What an agent there wrote is written on the Mac through the same service as an agent's write, by the settings of the Mac as they are now, whatever the server says of who wrote it. What the Mac does not take (memory off, agents may not write) stays on the server and is named. Records are taken for every place a chat of this Mac there ever had, given for those with a chat in the list.
- A change is decided on the Mac once (`machine_returns`), so a lost answer brings back nothing the user has rejected or deleted since. An entry changed on both sides keeps the Mac's text; the other stands beside it, a conflict in memory and a proposal in knowledge. A server never deletes on the Mac: a document gone there is archived here.
- Handles stay as they are on both sides: the Mac puts aside a block of numbers for each server (`MemoryHandleBlock`).

## Settings of the app

- A setting of the app a run follows while it works (`HomeAppSettings`: `agentsAtOnce`, and code mode or the classic tools with the bridges of a script) is that of the Mac the run is of, never the server's own; it is asked for by the run (`agentsAtOnceOf`, `modeOf`, `bridgesOf`). What a run takes once, at its start, goes with the start.

## What the user forbade their accounts

- `AccountRulesPart` carries what the user allowed of their accounts: the connections off for every agent (`AccountConnections`) and the GitHub account of each project (`CodeAccountService`). It holds for the runs of that Mac alone, whoever signed the server in, beside the server's own switches and never instead of them. A reader asks for a run (`offFor`, `loginOfRun`), never for the machine.
- What that Mac has not said is forbidden: every account connection is off, and no turn starts before its GitHub account is known. So the part goes first (`PARTS`), and with `mustHold` nothing that may set an agent to work leaves the Mac before the server has the newest of it (`MachineSync.hold`); what ends work never waits.
- `gh` on a server keeps its sign-ins in a file, where an account's folder does not find them. There the account `gh` works as needs no folder, and any other is refused.

## The CLIs' own files

- One way, Mac to server. What a CLI takes along is its own `OwnFiles` (`agents/adapters/<cli>/<cli>-own-files.ts`): folders, settings by an allowlist, plugins. A setting not on the list never goes; hooks, `env` and credential helpers never get on it.
- They lie in the CLI's real folders there, which the user's own terminal uses too. The ledger (`cli-files/`) knows every file, key and plugin that was laid and by whom: what stood there is put aside first, with its rights, and comes back; what could not be put back is named, stays in the ledger and is tried again by the next removal; what was changed there is never written over or taken out; two Macs share a file only while its text is the same.
- Nothing is read or written through a link, and a key from the wire names only a place this machine's own adapters list.
- Plugins are installed by the CLI itself from its marketplaces, in the background (`network-constraints.md` item 5).
- **A daemon writes into the home folder it runs in.** A spec boots one in a folder of its own (`homeOf` in `boot-daemon.ts`), a stand likewise: never the developer's.

## MCP servers

- They stand in the registry there under a list of the Mac's own (`mac-<geniro id>`) and under the Mac's project ids, approved as they were on the Mac. Keys go into the server's secrets file, and never stand beside another version of the server's address: the old ones go before a new definition comes, and with a removal before the definition goes. They are changed on the Mac only: the tools there refuse and say so.
- Of a sign-in only the access token goes, never the refresh token or the client: a copy that renewed itself would end the Mac's. The Mac renews it ahead of time while the server has a chat, and gives the new one.
- A server kept in a CLI's own config is named, never copied.
