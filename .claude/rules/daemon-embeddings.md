---
description: Search by meaning — the embedding child, embeddings.db and the fused searches
paths:
  - 'apps/daemon/src/v1/embeddings/**'
---

# Daemon — search by meaning

`v1/embeddings` serves on-device meaning search for memory, knowledge, chat search and team notes. Electron main downloads the model and pushes `PUT /v1/embeddings/config`; the daemon holds that config in memory only.

## The embedding child

- onnxruntime-node and the sqlite-vec extension load ONLY in the child (`worker/embedding-worker.ts`), never in the daemon: a native crash ends only the child.
- `EmbeddingProcessService` owns the one child as `AgentSessionRegistry` owns kept CLIs: spawned detached with `buildChildEnv`, journaled, closed by its own shutdown hook and by the pidfile and instance-lock hooks. It is NOT in `ProcessRegistry`, whose `activeCount` would block the idle exit and database compaction.
- `enableCpuMemArena: false`, `enableMemPattern: false` and inputs of at most `EMBEDDING_MAX_TOKENS` keep onnxruntime away from the allocations that crash it under Electron's Node. Do not move `onnxruntime-node` past 1.31.1 or `@huggingface/tokenizers` past 0.3.0 without re-measuring that, and that both give the tokens and vectors the stored index was built with.
- The model runs on ONE thread, and a run holds at most `EMBEDDING_BATCH_SIZE` rows and `EMBEDDING_BATCH_TOKENS` padded tokens: more threads cost twice the CPU, and a search question waits for the run in hand. Re-measure before changing either (numbers: `git log` of this file).
- `index` and `indexChats` have their own timeout: a step on one thread is slow, never failed. After each chat step the index rests as long as the step took; documents never wait on that rest.

## embeddings.db

- Opened by the child through `node:sqlite`, never through the MikroORM connection; no vector ever goes into `geniro.db`. Rows of another model's `<id>@<revision>` are never compared.
- A run's vectors, its team notes' included, are deleted when the run is, and a daily sweep drops those of runs that no longer exist. Deletions the daemon cannot hand to a running child go into the file's `deletions` table; the child drains it on open.
- `vec0` rowids are bound as `BigInt`: `node:sqlite` binds a JS number as REAL, which vec0 refuses as a key.

## Searches

- Every meaning query answers null when it is off, has no model, the child is down or the answer is late; the caller then returns exactly its word-search result.
- Word and meaning lists are fused by reciprocal rank fusion (`utils/rrf.ts`). The output line format of `memory_search` and `knowledge_search` and the JSON keys of `search_chats` never change.
- Feature modules register what is embedded (`registerDocuments`, `registerChats`); this module imports none of them.
- Chats embed only user and assistant messages of at least `EMBEDDING_CHAT_MIN_CHARS`, and a chat hit needs a stricter similarity than memory and knowledge: short replies matched nearly any query.
- A source switched off is never backfilled, enqueued or scored, and its vectors are dropped (`purgeExcluded`). Vectors older than the chat window are dropped, on a narrower window and again every day; a wider one, or a new `chat_reach`, walks the chats again. `meaningNote` is the one sentence a search adds while part of a source is left to words.
- Team notes are covered by the user's `chats` switch, only for threads that worked since the daemon started.
- Totals are counted in rowid windows with a turn for the event loop between them: one statement over the whole history held the daemon for seconds.
