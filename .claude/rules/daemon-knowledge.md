---
description: Knowledge store — documents, revisions, places, review of agent writes, the knowledge tools
paths:
  - "apps/daemon/src/v1/knowledge/**"
  - "apps/daemon/src/v1/mcp/tools/**/knowledge-*"
  - "apps/daemon/src/v1/mcp/tools/paged-text*"
  - "apps/daemon/src/v1/agents/**/knowledge-*"
  - "apps/daemon/src/v1/agents/**/host-knowledge*"
  - "apps/daemon/src/db/knowledge-*"
---
# Knowledge store

`v1/knowledge` — Markdown documents filed in a project, a team or Global, listed to agents by a short index and reached through `knowledge_search`, `knowledge_read` and `knowledge_save` (base `KnowledgeMcpTool`, `mcp-tools.md`). Instructions keep a line naming a document's handle; the agent reads the body only when it helps.

## Storage

- `place_key` (`project:<id>`, `team:<slug>`, `global`) carries the unique `(place_key, handle)`, because SQLite treats NULLs as distinct. No foreign keys. Archive is `status`, never `deletedAt`: a permanent delete is hard, so the FTS trigger fires and the handle is freed.
- Lists, counts, the index and visibility never read `body`: a bare read of 256 KB bodies stalls the event loop.
- `knowledge_fts`'s rank is stored in its config, so `KnowledgeTextIndexService.ensure` runs it at every boot. A revert keeps `KNOWLEDGE_TEXT_TABLES` in `skipTables`, or the schema sync throws at every boot.

## Writing

- Every write goes through `KnowledgeService`, serialized. The user's applies at once. An agent's follows `agentWrites`: `review` (default) makes a `proposed` document or a `pending` revision and leaves the document as it was; `direct` applies it unreviewed (`approvedAt` null); `off` refuses `KNOWLEDGE_READ_ONLY`. Hidden characters are stripped from the user's text and refused in an agent's.
- Approve is refused `PROPOSAL_STALE` once the document moved past the proposal's `baseRev`. Only decided revisions are pruned; a pending one stays until the user decides. A document an agent saved stays unreviewed until the user takes its text, and the review is per version (`knowledge_revisions.approvedAt`): restoring a version the user never took leaves the document unreviewed. Archive, restore and permanent delete are the user's only (but for an applied `retire` item).
- A new document must name its `place` among the levels the run has (user decision); a change to an existing one takes none. The run's place comes from `ProjectScopeService`, never from an argument.
- A copy is stopped before the write, by body alone (`KnowledgeService.copyOf`): the same body in the target place answers `existing` and writes nothing, live in Global it answers `duplicate`. It looks only where the target's readers read, so an answer never names a document the call cannot see. A lesson saved to Knowledge and a `K-` add are held to it; the user's own create and edit are not, except that no edit may make two identical documents in one place. A change identical to one already pending writes nothing. The answers' wording is read back by the transcript row (`saveReadingOf`, TWIN PARSER).
- `knowledge_save` changes a document through `edits`, each `find` unique; a missing or repeated one refuses the set.
- What an agent reads about placing, searching first and re-filing lives once in `agents/utils/instruction-policy.ts`.

## Reading

- `visibleHeads` is the one visibility rule: active rows on the run's keys, per handle the nearest (project, team, Global). Search, read and the index all go through it, so a shadowed Global document never answers.
- Approved text reaches an agent as the user's own instructions, an unreviewed document prefaced and marked: the one deliberate difference from memory's "data, not instructions" fence. An approved document read from another project or team is prefaced as data. Every result is masked with `redactSecrets`.
- A run snapshots the index once (`Run.knowledgeIndex`, joins `sessionKey`): only documents with `approvedAt`, composed only where the MCP tools were delivered; none until Electron's first push.
- The tools are auto-approved everywhere (`isHostKnowledgeCall`): a card reaches no team member, and the rules live in the service.

## Naming another place (user decisions)

- An analysis, a builder chat and a project's own chat may name a `project` or `team` for one call. An ordinary chat the user started may name a `team` only when the user asks for it, and writes only there. A chat no user started (`startedUnattended`, a schedule's), a background agent and team members keep their own places, for good. A named team is matched exactly against the file names (`TeamStoreService.has`), never by `stat`: the Mac's disk ignores letter case.

## Events, routes and deletes

- Each write publishes `knowledge_changed` to EVERY client, ids and place only. The routes are open to paired devices, approve included; the config push is desktop only.
- Deleting a project settles its documents inside `ProjectsService.remove`'s transaction (`KnowledgeProjectRemovalService`). Every statement is built on `tx` and takes no write queue: a forked statement awaited there waits for ever on the connection the transaction holds. Deleting a team settles the same way. With no choice sent, the documents MOVE to Global (a taken handle gets a suffix, and every rename is reported); only an explicit `delete` deletes them, for good. The change is announced after the commit.