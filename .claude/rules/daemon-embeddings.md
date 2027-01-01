---
description: Search by meaning — the embedding child, embeddings.db and the fused searches
paths:
  - "apps/daemon/src/v1/embeddings/**"
---
# Daemon — search by meaning

`v1/embeddings` serves on-device meaning search for memory, knowledge, chat search and team notes.

## The embedding child

- onnxruntime-node and the sqlite-vec extension load ONLY in the child (`worker/embedding-worker.ts`), never in the daemon: a native crash ends only the child.
- `EmbeddingProcessService`'s child is NOT in `ProcessRegistry`, whose `activeCount` would block the idle exit and database compaction.
- `enableCpuMemArena: false`, `enableMemPattern: false` and inputs of at most `EMBEDDING_MAX_TOKENS` keep onnxruntime away from the allocations that crash it under Electron's Node. Do not move `onnxruntime-node` past 1.31.1 or `@huggingface/tokenizers` past 0.3.0 without re-measuring that, and that both give the tokens and vectors the stored index was built with.
- The model runs on ONE thread, and a run holds at most `EMBEDDING_BATCH_SIZE` rows and `EMBEDDING_BATCH_TOKENS` padded tokens: more threads cost twice the CPU, and a search question waits for the run in hand. Re-measure before changing either.

## embeddings.db

- No vector ever goes into `geniro.db`.
- `vec0` rowids are bound as `BigInt`: `node:sqlite` binds a JS number as REAL, which vec0 refuses as a key.

## Searches

- The output line format of `memory_search` and `knowledge_search` and the JSON keys of `search_chats` never change.
- Feature modules register what is embedded; `v1/embeddings` imports none of them.
- Team notes are covered by the user's `chats` switch, only for threads that worked since the daemon started.
