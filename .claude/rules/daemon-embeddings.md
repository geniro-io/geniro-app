---
description: Search by meaning — the embedding child, embeddings.db and the fused searches
paths:
  - "apps/daemon/src/v1/embeddings/**"
---

# Daemon — search by meaning

`v1/embeddings` turns on-device meaning search on for memory, knowledge and chat search. Electron main downloads the model (`apps/ui/src/main/search-model/`) and pushes `PUT /v1/embeddings/config`; the daemon holds that config in memory only.

## The embedding child

- onnxruntime-node and the sqlite-vec extension load ONLY in the child (`worker/embedding-worker.ts`), never in the daemon process: a native crash in onnxruntime ends only the child.
- `EmbeddingProcessService` owns the one child like `AgentSessionRegistry` owns kept CLI processes: spawned detached with `buildChildEnv({ ELECTRON_RUN_AS_NODE: '1' })`, journaled with `trackDetachedChild`, closed by its own shutdown hook and by the pidfile and instance-lock hooks. It is NOT in `ProcessRegistry`, whose `activeCount` would block the idle exit and database compaction.
- The session options `enableCpuMemArena: false` and `enableMemPattern: false` and inputs of at most `EMBEDDING_MAX_TOKENS` tokens keep onnxruntime away from the allocations that crash it under Electron's Node. Do not move `onnxruntime-node` past 1.30.0 without re-measuring that.
- After `EMBEDDING_IDLE_UNLOAD_MS` with no request the child is stopped; a crash is restarted after `EMBEDDING_RESTART_DELAYS_MS`, then left down until the next config push.
- The model runs on ONE thread (`intraOpNumThreads: 1`): four threads cost twice the CPU seconds for the same texts and put the child at 300–350% for as long as a step lasts. onnxruntime-node's `session.run` blocks the child's own thread (`backend.js` calls the native `run` inside a `setImmediate`), so a search question waits for the model run in hand. A run therefore holds at most `EMBEDDING_BATCH_SIZE` rows and `EMBEDDING_BATCH_TOKENS` padded tokens (`planBatches`, longest texts first, results put back in the order asked; a text over the limit runs alone). Measured 2026-12-15 on 32 texts (8 of 480 words, 8 of 200, 16 of 60) with a question every 500 ms: four threads in rows of 8 took 14.1–14.8 CPU s in 4.3–5.0 s and a question waited 2.0–2.3 s (up to 3.7 s); one thread in these runs took 8.3–8.7 CPU s in 8.3–9.6 s and a question waited 1.1–1.3 s (up to 1.6 s). Fixed rows of 1 cost 13.3 CPU s and rows of 4 made a question wait 2.3–4 s, so neither is used. Re-measure before changing either limit.
- `index` and `indexChats` requests have their own budget, `EMBEDDING_INDEX_TIMEOUT_MS`: a step on one thread is slow, never failed. Every other request keeps `EMBEDDING_BATCH_TIMEOUT_MS` or `EMBEDDING_CONTROL_TIMEOUT_MS`.
- After each chat step the index rests as long as that step took, at most `EMBEDDING_CHAT_REST_MAX_MS` (a step the Mac slept through reads as hours) (`EmbeddingIndexService.timedChatStep`, `restFromChats`), so a long chat backfill uses about half a core on average and the first index of a long history takes about four times as long as it did on four threads (twice for the one thread, twice for the rest). Documents (memory, knowledge) never wait on it: an `enqueue` interrupts the rest, documents run first, and the rest goes on. A pushed config, a switch-off, `clear()` and shutdown end it for good (`cutChatRest`).

## embeddings.db

- `<userData>/embeddings.db` is opened by the child through `node:sqlite` (the driver the extension was measured with), never through the MikroORM connection, never listed in `skipTables`, and no vector ever goes into `geniro.db`.
- Every vector carries its model's `<id>@<revision>`; rows of another model are never compared.
- Deletions the daemon cannot hand to a running child go into the file's `deletions` table through a plain `node:sqlite` connection; the child drains it on open.
- `vec0` rowids are bound as `BigInt`: `node:sqlite` binds a JS number as REAL, which vec0 refuses as a key.

## Searches

- Every meaning query answers null when meaning search is off, has no model, the child is down or the answer misses `EMBEDDING_QUERY_TIMEOUT_MS`; the caller then returns exactly its word-search result.
- Memory, knowledge and chats fuse their word lists with the meaning list by reciprocal rank fusion (`utils/rrf.ts`). The output line format of `memory_search` and `knowledge_search` and the JSON keys of `search_chats` never change.
- Feature modules register what is embedded (`registerDocuments`, `registerChats`); this module imports none of them.
- Chats embed only user and assistant messages of at least `EMBEDDING_CHAT_MIN_CHARS` characters (`ChatSearchIndexDao.embeddable`), and a chat meaning hit needs `EMBEDDING_CHAT_MIN_SIMILARITY`, stricter than memory and knowledge (`EMBEDDING_MIN_SIMILARITY`): short replies matched nearly any query. `meaningHitsAmong` applies the same length rule, so a vector an older index kept for a short message is never returned.
- The pushed config also names which sources are embedded (`sources`) and how many days back chats go (`chatWindowDays`, null all time). A source switched off is never backfilled, enqueued, polled or scored (its meaning query answers null, so the caller keeps its word result), and `purgeExcluded` — run by the next work after a push and after the daily sweep, once the stored counts are read — drops its vectors (`dropSource`; for chats, their walk cursors too). With a window, the chat walk embeds only messages created inside it, the back walk stops at the first page of `EMBEDDING_CHAT_STEP_ITEMS` messages that holds none inside it (`created_at` is the row's insert time — the `TimestampsEntity` default, which `persistItemAndEmit`, the only insert, never overrides — so it rises with the rowid and the walk loses nothing unless the system clock is set back by more than the window's width), and `deleteChatsBefore` drops older vectors, again every day as messages age out. The window the index was last trimmed to is kept in the file's `meta` (`chat_window_days`), so a wider window after a restart still walks the chats again from the newest; a push is not compared with the previous push. Which chats search reaches is kept there too (`chat_reach`): a new value walks every chat again once, so chats that became searchable get their vectors. `meaningNote` is the one sentence a search adds while search by meaning is on but leaves part of a source to words: `memory_search` and `knowledge_search` end with it, `search_chats` and the app's chat search put it in `partialReason`, and the Knowledge page's search shows it (`KnowledgeList.meaningNote`).
- A stored chat message calls `EmbeddingIndexService.chatAdded`, which, while chats wait for power, broadcasts `embeddings_changed` so an open Search page shows the pause.
- `status()` counts the totals at most once per `EMBEDDING_TOTALS_FRESH_MS`, and status reads that arrive during a count share it. The chat total is counted in `EMBEDDING_CHAT_COUNT_WINDOW` windows of `items` rowids with a turn for the event loop between them (`ChatEmbeddingSourceService`): one statement over the whole history held the daemon for seconds.
