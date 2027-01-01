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

`v1/knowledge` — Markdown documents filed in a project, a team or Global, listed to agents by a short index and reached through `knowledge_search`, `knowledge_read` and `knowledge_save` (base `KnowledgeMcpTool`, `mcp-tools.md`), and managed through `knowledge_manage` (a resource card). Instructions keep a line naming a document's handle; the agent reads the body only when it helps.

## Storage

- `place_key` (`project:<id>`, `team:<slug>`, `global`) carries the unique `(place_key, handle)`, because SQLite treats NULLs as distinct. No foreign keys. Archive is `status`, never `deletedAt`: a permanent delete is hard, so the FTS trigger fires and the handle is freed.
- Lists, counts, the index and visibility never read `body`: a bare read of 256 KB bodies stalls the event loop.
- `knowledge_fts`'s rank is stored in its config, so `KnowledgeTextIndexService.ensure` runs it at every boot. A revert keeps `KNOWLEDGE_TEXT_TABLES` in `skipTables`, or the schema sync throws at every boot.

## Writing

- Every write goes through `KnowledgeService`, serialized. The user's new document names its own id, so a Save pressed again after a lost answer is answered with the one it made (`daemon-projects-tasks.md`). The user's applies at once. An agent's follows `agentWrites`: `review` (default) makes a `proposed` document or a `pending` revision and leaves the document as it was; `direct` applies it unreviewed (`approvedAt` null); `off` refuses `KNOWLEDGE_READ_ONLY`. Hidden characters are stripped from the user's text and refused in an agent's.
- Approve is refused `PROPOSAL_STALE` once the document's text moved past the proposal's `baseRev`, and `PROPOSAL_MOVED`, at any rev, once the document stands in another place than when the change was made (`knowledge_revisions.placeKey`, `revision.movedFrom`), since its readers are not the ones it was proposed for. The approve then names the place it stands in now (`{place}`; user decision); any other named place is refused, whatever the change recorded. A move, and a deleted project's or team's move to Global, first writes the place left onto the pending changes that recorded none, in its own transaction (`keepPendingPlace`). Only decided revisions are pruned; a pending one stays until the user decides. A document an agent saved stays unreviewed until the user takes its text, and the review is per version (`knowledge_revisions.approvedAt`): restoring a version the user never took leaves the document unreviewed. Archive, restore, a move, a rename, the index switch, bringing back an earlier version and a permanent delete are written only by the user's press: on the Knowledge page, on an agent's `knowledge_manage` card, or by applying a `retire` item.
- A new document must name its `place` among the levels the run has (user decision); a change to an existing one takes none. The run's place comes from `ProjectScopeService`, never from an argument.
- Whether new chats list a document is the user's own choice, kept apart from its review (user decision): `index` and `search_only` alone write `searchOnly`, taking a document off the list leaves it reviewed, and no edit, approval, restored version or agent write puts it back. Listing a document nobody reviewed also takes its text as the user's.
- A copy is stopped before the write, by body alone (`KnowledgeService.copyOf`): the same body in the target place answers `existing` and writes nothing, live in Global it answers `duplicate`. It looks only where the target's readers read, the target place and Global. A lesson saved to Knowledge and a `K-` add are held to it; the user's own create and edit are not, except that no edit may make two identical documents in one place. A change identical to one already pending writes nothing. The answers' wording is read back by the transcript row (`saveReadingOf`, TWIN PARSER).
- A new document from `knowledge_save` alone is checked once more, against the other places the call reads (`sameTextReadBy`): where a live document there holds the same body, nothing is written and `moveInstead` names it and the `knowledge_manage` move. A copy is never a move; places the call does not read are never looked at, so an answer never names a document it cannot see. Copies saved before this rule stay.
- `knowledge_save` changes a document through `edits`, each `find` unique; a missing or repeated one refuses the set. It takes no `fromVersion` (refused, naming `restore_version`).
- What an agent reads about placing, searching first and re-filing lives once in `agents/utils/instruction-policy.ts`.

## Moving and managing (`KnowledgeService.manage`)

- Every lifecycle step but a text edit is this ONE operation, for the page and the agent's card alike: up to `KNOWLEDGE_MANAGE_MAX` documents at once, all or none.
  - A pinned `rev` that moved answers `stale`. A handle the target place holds, or two of the batch landing on one, is refused `HANDLE_TAKEN` naming a free one, never overwritten. A proposed document is refused. `delete` takes only an archived document unless `archiveFirst`; `index` and `search_only` only an active one.
  - A step that changes nothing answers `unchanged` with no event, a delete of a document already gone too, so a repeated press is safe.
- A move keeps the row: id, text, rev, history and `approvedAt` stay; only the place (and the handle) changes, and it publishes `moved`. History moves with it: when a move gains readers, the card and the Place field say they can read the earlier versions too (user decision).
- The rows, the dropped old revisions and the heads the answer carries are one transaction and the events go out after it, so a failure means nothing was written; an approve, a reject and a text edit write the same way (`writeTrimmed`). That transaction first reads again, past the entities already loaded, that the target place exists and each document stands as planned (`driftSince`), because a project's removal runs outside this queue: `NO_PROJECT`, `NO_TEAM` or `KNOWLEDGE_CHANGED`.
- **Consent**: the preview, its words and the press's check come from one reading in one turn of the queue (`planOf`), and a press is refused `KNOWLEDGE_CHANGED`, writing nothing, unless what the user was shown still holds (`consentToken`, `stepConsent`). Accepted limit: a team's YAML, a project's instructions and the settings stand outside the queue and may change between that check and the write.
- The page's move may carry the edited title, when-to-read and body, all three or none, applied in ONE flush: a refusal writes neither, a success is one revision with `moved` then `updated`.
- The page deletes an active document through `archive-and-delete`, one transaction pinned at what its dialog showed, never an archive call and then a delete call; `DELETE` takes an archived one only. A document already gone answers `{deleted: false}`, so the page never claims that delete as its own.
- **The preview** (`movePreview`, `utils/knowledge-audience.ts`), drawn alike by the card and the Place field:
  - Who gains and loses the document is judged by what each kind of chat finds before and after, never by the two places alone: one shadowed by a document of the same handle gains readers when it moves under another. Each group is named by every place a chat must stand in and those it must not.
  - An archived document has no readers now; its preview says who reads it once restored. A move whose handle is taken changes nothing until it has a free one.
  - A reference (in documents, projects, agents and teams, the user's custom instructions) is resolved as its reader resolves the handle, in every context that reads its source: it loses the document, is redirected to another, or is captured by this one, for some or all of them. Documents moved together are judged on where all of them end.
  - What it could not read, or a scan that met its cap, is listed in `incomplete`, and it then never claims a complete list; an unreadable team file is "some teams", since the reader may not see that team.
- **Old addresses** (`knowledge_addresses`): a move or rename, a handle changed by an edit included, leaves its old place and handle, one row per address for the last document to leave it; a deleted document takes its addresses along, so an earlier owner never speaks for one again. A `knowledge_read` of a handle nothing answers says where it went (`movedTo`, `MOVED:`; TWIN PARSER `READ_MOVED` in the renderer), never its text, and only when the caller reaches it there now; else it answers as for any unknown handle, so nothing of a place the caller cannot read leaks. A running chat keeps the index it started with.
- **`knowledge_manage`** (`agents/services/knowledge-manage-card.ts`): one card per step, with a row per document, its place and status before and after, the readers, the references and, for a delete, that it cannot be undone. Archive and delete is one press (user decisions).
  - Offered only while Knowledge is on and agents may write; both are read again inside the write (`byAgent`), so a press after either was turned off writes nothing.
  - A handle means the active document unless the step is `restore` or the call says `archived: true`, so the two of one handle are never confused.
  - The card and its refusals name only places the caller reads: what lies outside is one "Elsewhere" line, unnamed readers, and a taken handle with no suggestion. A move to a place the caller cannot see names it to the user, while the agent hears the key it gave (`HostResourceCard.told`). A press that no longer holds never says where a document stands now.
  - `restore_version` is a step of its own: the press writes that version's text of one active document as its next revision, pinned like every step.

## Reading

- `visibleHeads` is the one visibility rule: active rows on the run's keys, per handle the nearest (project, team, Global). Search, read and the index all go through it, so a shadowed Global document never answers. A read that finds a document and then its body, a version or its history does both in one read transaction (`inOneRead`), so a move between the two is never read through. Every document a result names carries `#<first eight of its id>` (`knowledgeIdMark`; TWIN PARSER with the transcript row).
- The archive is closed to agents (user decision): a search with `status: "archived"` and a read of an archived handle give its name, place and metadata, never its text or an archived version's, and that search matches the title and when-to-read line only, never the body or its meaning. The app's fallback search reads the archive the same way. `history` lists applied versions only, never a pending or rejected one.
- Approved text reaches an agent as the user's own instructions, an unreviewed document prefaced and marked: the one deliberate difference from memory's "data, not instructions" fence. An approved document read from another project or team is prefaced as data. Every result is masked with `redactSecrets`.
- A run snapshots the index once (`Run.knowledgeIndex`, joins `sessionKey`): only documents that are `listed` (`listedInNewChats`: reviewed, and not `searchOnly`), composed only where the MCP tools were delivered; none until Electron's first push.
- The tools are auto-approved everywhere (`isHostKnowledgeCall`): a card reaches no team member, and the rules live in the service.

## Naming another place (user decisions)

- An analysis, a builder chat and a project's own chat may name a `project` or `team` for one call. An ordinary chat the user started may name a `team` only when the user asks for it, and writes only there. A chat no user started (`startedUnattended`, a schedule's), a background agent and team members keep their own places, for good. A named team is matched exactly against the file names (`TeamStoreService.has`), never by `stat`: the Mac's disk ignores letter case.

## Events, routes and deletes

- Each write publishes `knowledge_changed` to EVERY client, ids and place only. The routes are open to paired devices, approve included; the config push is desktop only.
- Deleting a project settles its documents inside `ProjectsService.remove`'s transaction (`KnowledgeProjectRemovalService`). Every statement is built on `tx` and takes no write queue: a forked statement awaited there waits for ever on the connection the transaction holds. Deleting a team settles the same way. A deleted document's vectors are dropped after its commit. With no choice sent, the documents MOVE to Global (a taken handle gets a suffix, and every rename is reported); only an explicit `delete` deletes them, for good. The change is announced after the commit.