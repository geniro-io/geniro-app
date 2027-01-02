---
description: Knowledge store — documents, revisions, places, review of agent writes, the knowledge tools
paths:
  - "apps/daemon/src/v1/knowledge/**"
  - "apps/daemon/src/v1/mcp/tools/**/knowledge-*"
  - "apps/daemon/src/v1/mcp/tools/paged-text*"
  - "apps/daemon/src/v1/agents/**/knowledge-*"
  - "apps/daemon/src/v1/agents/**/host-knowledge*"
  - "apps/daemon/src/db/knowledge-*"
  - "apps/ui/src/renderer/chats/knowledge-tool-row*"
  - "apps/ui/src/renderer/chats/own-tool-call*"
  - "apps/daemon/src/v1/agents/utils/instruction-policy*"
---
# Knowledge store

`v1/knowledge` — Markdown documents filed in a project, a team or Global, listed to agents by a short index, reached through `knowledge_search`, `knowledge_read` and `knowledge_save` (base `KnowledgeMcpTool`) and managed through `knowledge_manage` (a resource card).

## Storage

- `place_key` (`project:<id>`, `team:<slug>`, `global`) carries the unique `(place_key, handle)`, because SQLite treats NULLs as distinct. No foreign keys. Archive is `status`, never `deletedAt`: a permanent delete is hard, so the FTS trigger fires and the handle is freed.
- Lists, counts, the index and visibility never read `body`: a bare read of large bodies stalls the event loop.
- `knowledge_fts`'s rank is stored in its config, so `KnowledgeTextIndexService.ensure` runs it at every boot. A revert keeps `KNOWLEDGE_TEXT_TABLES` in `skipTables`, or the schema sync throws at every boot.

## Writing

- Every write goes through `KnowledgeService`, serialized.
- Approving a change whose document has moved since names the place it stands in now (user decision). An agent never archives, restores, moves, renames, lists, brings back a version of or deletes a document by itself: each is written only by the user's press, on the Knowledge page, on a `knowledge_manage` card or by applying a `retire` item.
- An agent's new document must name its `place` among the levels the run has (user decision).
- Whether new chats list a document is the user's own choice, kept apart from its review (user decision): no edit, approval, restored version or agent write changes it.
- An agent's write of a body its target already holds is stopped as a copy. The user's own create and edit are not, except that no edit may make two identical documents in one place. The wording of a save's answers is read back by the transcript row (`saveReadingOf`, TWIN PARSER).
- What an agent reads about placing, searching first and re-filing lives once in `agents/utils/instruction-policy.ts`.

## Moving and managing (`KnowledgeService.manage`)

- Every lifecycle step but a text edit is this ONE operation, for the page and the agent's card alike.
- When a move gains readers, the card and the Place field say they can read the earlier versions too (user decision). A preview calls an unreadable team file "some teams", since the reader may not see that team.
- Accepted limit of the check a press makes of what the user was shown: a team's YAML, a project's instructions and the settings stand outside the write queue and may change between that check and the write.
- The `MOVED:` answer of a `knowledge_read` at an old address is read back by the renderer's `READ_MOVED` (TWIN PARSER).
- `knowledge_manage` raises one card per step, and archive and delete is one press (user decisions).
- The card answers by itself, for a reader without the chat: the document's title, the agent's reason, and for an archive or a delete what replaces it and what is lost (user decision). `reason` and `lost` are required for that; the handle stands on it only when the step changes it.
- "No instructions or other documents" stands on a card only when every text the search covers was read and none outside the chat's places names the document; anything else says what was not checked. The search covers documents and the instructions of projects, teams, saved agents, labels, task types and the user; a new kind of instruction joins it, or the card's own "Not checked" line. An archive's and a delete's references are on the card but not in its consent, unlike a move's.

## Reading

- Search, read and the index all go through `visibleHeads`, the one visibility rule. Every document a result names carries `#<first eight of its id>` (`knowledgeIdMark`; TWIN PARSER with the transcript row).
- The archive is closed to agents (user decision): a search or a read of it gives a document's name, place and metadata, never its text or an earlier version's, nor a match on them.
- Approved text reaches an agent as the user's own instructions, an unreviewed document prefaced and marked: the one deliberate difference from memory's "data, not instructions" fence. Every result is masked with `redactSecrets`.
- The tools are auto-approved everywhere (`isHostKnowledgeCall`): a card reaches no team member, so their limits live in the service.

## Naming another place (user decisions)

- An analysis, a builder chat and a project's own chat may name a `project` or `team` for one call. An ordinary chat the user started may name a `team` only when the user asks for it, and writes only there. A chat no user started (`startedUnattended`, a schedule's), a background agent and team members keep their own places, for good. A named team is matched exactly against the file names (`TeamStoreService.has`), never by `stat`: the Mac's disk ignores letter case.

## Events, routes and deletes

- The knowledge routes are open to paired devices, approve included.
- Inside `ProjectsService.remove`'s transaction every statement is built on `tx` and takes no write queue: a forked statement awaited there waits for ever on the connection the transaction holds. With no choice sent, a deleted project's or team's documents MOVE to Global; only an explicit `delete` deletes them, for good.
