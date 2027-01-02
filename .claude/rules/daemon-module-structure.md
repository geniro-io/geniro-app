---
description: Daemon module layout, layers, the HTTP contract, and queries through typed builders, never raw SQL
paths:
  - "apps/daemon/src/**"
  - "packages/mikroorm/src/base.dao*"
  - "packages/mikroorm/src/base.entity*"
---
# Daemon modules and queries

A feature module (`apps/daemon/src/v1/<name>/`) keeps only `<name>.module.ts` and its types file at its root. Everything else goes in a kind-directory from the start, even temporarily; create only the ones it needs.

## Kind-directories

- `controllers/` — route + delegation only, one `@Controller` class per file, no module-scope functions.
- `dao/` — extends `BaseDao`, injects `EntityManager` from `@mikro-orm/sqlite`. `entity/` — MikroORM entities. `dto/` — Zod DTOs via `createZodDto()`.
- `utils/` — pure helpers with no DI, plain kebab names. The `*.utils.ts` suffix is used only inside `adapters/<name>/utils/` and `adapters/utils/`.
- `adapters/` (`agent-adapters.md`; a CLI's own services live in its adapter directory, not `services/`), `gateways/` (Socket.IO), `tools/` (geniro's MCP tools, `v1/mcp/` only), `trackers/` (how each issue tracker is asked and read, `v1/task-trackers/` only), `worker/` (a child process's code, `v1/embeddings/` and `v1/speech/` only; the Nest graph imports nothing from it but types and the `node:sqlite` dialect).
- `__tests__/` — a fixture, process double, builder or vendored data file several specs share, never the specs themselves. The directory is what keeps test code out of `dist/`, so never use a filename suffix instead. A helper only one spec uses is declared in that spec.

A type used by one file may stay unexported in it; once a second file imports it, it moves to the module's types file (`<name>.types.ts`).

## Layers and entities

- Controller → Service (all logic) → DAO → Entity.
- Entities use `@mikro-orm/decorators/legacy`, extend `TimestampsEntity`, and declare explicit column types (`@PrimaryKey({ type: 'string' })`, …); swc discovery needs them. Declare dates with the `DateTimeType` class, never `'datetime'` (the string form marks every loaded entity dirty).

## Sharing code

- Cross-module logic is extracted into its owning module and imported, never copied.
- Anything that crosses to the renderer outside the generated HTTP contract (a CLI tool payload, a WS envelope, an on-disk handshake file) is a deliberate twin parser: an independent implementation on each side, each with a `TWIN PARSER:` doc block naming the other. A shape change on one side must be made on the other.

## The HTTP contract (`v1/*`)

- Wire shapes are zod schemas in each module's types file; TS types are `z.infer` of them. Shared schemas carry `.meta({ id })` so they become named OpenAPI components. A response DTO's root schema must not: the dangling `$ref` breaks the whole OpenAPI document.
- Declare responses with `@ZodResponse({ status, type })` (nestjs-zod). `exportChat` alone streams its JSON through `@Res()`: serialised whole, a long thread held the event loop for seconds. No `@nestjs/swagger` CLI plugin (swc cannot run it).
- Every controller has `@ApiTags`, `@ApiBearerAuth` and `@ApiOperation({ operationId })`.
- `TeamSchema` stays default-free so request and response collapse to one type; YAML defaults live in `TeamYamlSchema`.

## Queries

Every query goes through MikroORM's QueryBuilder or its typed Kysely builder (`EntityManager.getKysely()`).

- Never hand-write SQL or SQL fragments: no SQL strings to `execute()`, no `raw()`, no SQL template tags. Pass dynamic values as builder parameters; never interpolate input into table names, column names or query text.
- Inside a transaction, build every read and write from that transaction's `EntityManager`.
- When a builder bypasses MikroORM's entity filters, add the soft-delete and scope filters explicitly.
- Read a row other code writes through a fork (`this.em.fork()`) or the caller's `EntityManager`, never the DAO's default: that is the global one, whose identity map keeps the first copy it loaded, so a later read returns stale fields — `BaseDao.getById(id)` without an `em` included.
- A statement that cannot be cut into batches runs through `readOffThread` (`db/off-thread-read.ts`): it sees committed rows only and skips the ORM's value conversion. A read that can be cut is cut instead (`agents/utils/event-loop-slices.ts`), unless it walks transcript rows of many runs: they lie scattered over the file, so one short statement can wait seconds for the disk. Such reads go through `readAllOffThread`, several statements to a worker, in batches the caller bounds.

The recorded raw-SQL exceptions; any other need records its reason here:

- **Full-text index DDL**, `db/*-text-index.ddl.ts` (`chat_text`, `memories_fts`, `knowledge_fts`): the FTS5 table, its triggers, the rebuild's `DROP`s and the `rank` settings, built from constants only by `textIndexDdl` (`db/text-index.ts`). Change a statement only by bumping the version of every index it stands in. The tables are listed in `schemaGenerator.skipTables`; keep each in step with its table on a rename. Join `chat_text` to `items` by rowid, never by `item_id`: an FTS5 column is `UNINDEXED`, so that join scans the whole index for every row.
- **Compaction**, `v1/storage/utils/vacuum-database.ts`: `VACUUM` and `wal_checkpoint(TRUNCATE)` on a connection of its own in a worker thread, only at daemon start, before listen. It holds the write lock throughout, and a running daemon's writes give up after 5 s.
- **`pragma()`** reads (`StorageService.freeBytes`) and the journal mode in `main.ts`.
- **A spec's `EXPLAIN QUERY PLAN`** over a statement the DAO itself sent (`item.dao.spec.ts`), never production code.
- **The embedding child's own file**, `v1/embeddings/worker/embedding-store.ts`: the `vec0` table, the sqlite-vec calls and KNN constraint (values bound), its pragmas and `VACUUM`.
