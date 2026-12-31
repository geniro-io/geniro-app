---
description: Packages vendored from the sibling Geniro repo — keep changes minimal; the deliberate local changes
paths:
  - "packages/**"
---

# A note on vendored packages

`packages/{common,http-server,metrics,mikroorm}` are copied from the sibling Geniro monorepo (`../geniro` beside this checkout). Keep changes minimal so fixes can flow between the repos. The deliberate local changes:

`packages/client` is not one of them: it is geniro's own (`docs/code-map.md` → _Repository_).

- Sentry removed from `common` and the `http-server` exception path; OIDC auth in `http-server` left dormant.
- `mikroorm` driver swapped from Postgres to `@mikro-orm/sqlite`.
- `http-server`: `runHttpApp` / `buildHttpServerExtension` gained `host` / `portFallback` / `onListening` (defaults keep upstream's `0.0.0.0`); `setupSwagger` gained an optional `swagger.guard(authorization)` and builds the OpenAPI document on the first request for it, not at setup; `buildHttpNestApp` passes Nest's `forceCloseConnections: true`, so a request still open at shutdown cannot hold the server's close and the shutdown hooks after it; `utils/openapi-schemas` canonicalizes duplicate components and fails the document on a dangling `$ref`.
- `http-server`'s `ZodValidationPipe` leaves the values out of a refusal when the DTO class says `static readonly hidesInput = true`: the refusal is answered and logged.
- `http-server`'s `redactSecretQueries` masks the artifact page's `key` parameter; keep that name in any fix that flows back.
- `mikroorm`'s `BaseDao.hardDeleteIncludingSoftDeleted`: a separate method so the destructive purge is never reachable through an option.
- The `lint` and `lint:fix` scripts run `oxlint` beside `eslint`: the root ESLint config carries no type-aware rules.
- `mikroorm`'s `TimestampsEntity` declares its dates with the `DateTimeType` class (the `'datetime'` string makes every loaded entity dirty and re-dates rows on flush).
