#!/bin/bash

# Upgrade every workspace package.json (root + apps/* + packages/*) to the
# latest versions, leaving the workspace:* internal refs (@packages/* and
# @geniro/*) untouched, then reinstall. Monorepo recursion + root inclusion come
# from .ncurc.json (workspaces: true, root: true) — don't pass --deep/--workspaces here too.
# Run as `pnpm run upgrade`: bare `pnpm upgrade` is pnpm's built-in alias for
# `pnpm update` and never reaches this script.
#pnpm update --latest --recursive
#
# zod and nestjs-zod are held, and lifted together:
# - nestjs-zod ~5.4: from 5.5 on each named schema is registered under its bare
#   id AND as `<Id>_Output`, which canonicalizeOpenApiSchemas does not merge, so
#   the generated client grows `*Output` twins (5.6.0 with zod 4.6.7: 18 files
#   change).
# - zod ~4.4: from 4.5 on a root `.meta({ id })` schema is emitted as a `$ref`,
#   which nestjs-zod reads only since 5.6.0 (BenLorantfy/nestjs-zod#475).
# Lift both once `pnpm generate:api` produces an empty diff.
#
# The fastify and socket.io `overrides` in pnpm-workspace.yaml are exact pins
# this script never moves: after an upgrade, set each to the version
# @nestjs/platform-fastify / @nestjs/platform-socket.io pins (or newer).
#
# onnxruntime-node and @huggingface/tokenizers are moved by hand, once the search
# model was measured again (.claude/rules/daemon-embeddings.md); the first also
# names its library in scripts/build-mac.mjs.
#
# typescript is held at ^6: typescript-eslint and @swc-node/register declare
# peers below 7, and `peer: true` cannot see that from a workspace that depends on
# neither, so ncu would move those workspaces alone onto a second compiler.
#
# electron is held at 45.8.0: from 45.8.1 on a page crashes when it reads a style
# inside a skipped (content-visibility) row that holds a size container
# (electron/electron#56405), as the chat transcript and many sites do. Lift it to
# a version scripts/__tests__/electron-window.test.mjs passes on.
ncu -u --reject "/^(@(packages|geniro)\/|zod$|nestjs-zod$|typescript$|electron$|onnxruntime-node$|@huggingface\/tokenizers$)/"
pnpm install
