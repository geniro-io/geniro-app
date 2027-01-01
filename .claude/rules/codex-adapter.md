---
description: The codex CLI adapter — app-server per conversation, steering, stop grace, turn fencing
paths:
  - "apps/daemon/src/v1/agents/adapters/codex/**"
  - "apps/daemon/src/v1/agents/utils/write-containment*"
---
# The codex adapter

`codex app-server`, one process per conversation. Sentences below that say "never" were measured on codex-cli 0.162–0.177; re-measure before relaxing one.

## Turn and thread config

- Every turn sends its full approval, sandbox, model and effort: codex keeps overrides. The context window joins `sessionKey`.
- codex runs the user's `PermissionRequest` hooks BEFORE it raises an approval. A turn with an approval mode switches those hooks off in the thread config only: never an administrator's, never the user's other hooks, never their files.
- `acceptEdits` auto-accepts a file change only if every path and move target is inside `cwd` by `utils/write-containment.ts` (both readings) and has no other hard links; anything else is a card.
- A Fast turn's sub-agents are priced at list.
- codex's own code mode is per model and cannot be switched off.

## Skills

- `turn/steer` loads no skill.

## Commands and late work

- `turn/interrupt` does not end a running command: a stopped turn terminates its OWN items through `thread/backgroundTerminals/list` + `terminate`; never an earlier turn's terminal, never `clean`.
