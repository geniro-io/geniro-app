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
- What does not go or stands differently there is one line in `stayed`, with its reason. Nothing is left out in silence.

## Whose it is on the server

- Every Mac has a home of its own there, by its Geniro id: `homes/<id>/` with an SQLite store run by the same `MemoryService` and `KnowledgeService`. A run a Mac started carries its home and its project there (`RunHomes`), and its tools, index and instructions read that home alone: never the server's own memory, nor another Mac's. Code that reads memory, knowledge or the registry for a run asks `ofRun(runId)`.
- Only what a chat there may see goes: global entries, and those of a project or team once a chat of it is on that server.
- A Mac that was let go loses its home, and only its own: main names whose access ended (`x-geniro-access`, which the gateway sets and no client may), `DELETE /v1/machine-sync/homes?access=` under `MainOnlyGuard`.

## Memory and knowledge

- What an agent there wrote is written on the Mac through the same service as an agent's write, so the review setting holds, whatever the server says of who wrote it. An entry changed on both sides keeps the Mac's text; the other stands beside it, a conflict in memory and a proposal in knowledge. A server never deletes on the Mac: a document gone there is archived here.
- Handles stay as they are on both sides: the Mac puts aside a block of numbers for each server (`MemoryHandleBlock`).

## The CLIs' own files

- One way, Mac to server. What a CLI takes along is its own `OwnFiles` (`agents/adapters/<cli>/<cli>-own-files.ts`): folders, settings by an allowlist, plugins. A setting not on the list never goes; hooks, `env` and credential helpers never get on it.
- They lie in the CLI's real folders there, which the user's own terminal uses too. The ledger (`cli-files/`) knows every file, key and plugin that was laid and by whom: what stood there is put aside first and comes back; what was changed there is never written over or taken out; two Macs share a file only while its text is the same.
- Nothing is read or written through a link, and a key from the wire names only a place this machine's own adapters list.
- Plugins are installed by the CLI itself from its marketplaces, in the background (`network-constraints.md` item 5).
- **A daemon writes into the home folder it runs in.** A spec boots one in a folder of its own (`homeOf` in `boot-daemon.ts`), a stand likewise: never the developer's.

## MCP servers

- They stand in the registry there under a list of the Mac's own (`mac-<geniro id>`) and under the Mac's project ids, approved as they were on the Mac. Keys go into the server's secrets file. They are changed on the Mac only: the tools there refuse and say so.
- Of a sign-in only the access token goes, never the refresh token or the client: a copy that renewed itself would end the Mac's. The Mac renews it ahead of time while the server has a chat, and gives the new one.
- A server kept in a CLI's own config is named, never copied.
