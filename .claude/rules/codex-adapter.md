---
description: The codex CLI adapter — app-server per conversation, steering, stop grace, turn fencing
paths:
  - "apps/daemon/src/v1/agents/adapters/codex/**"
---
# The codex adapter

`codex app-server`, one process per conversation; a chat in the Codex cloud is `codex exec --cloud` instead (`daemon-cloud-chats.md`). Sentences below that say "never" were measured on codex-cli 0.162–0.177; re-measure before relaxing one.

## Turn and thread config

- Every turn sends its full approval, sandbox, model and effort: codex keeps overrides. The context window joins `sessionKey`.
- geniro's MCP endpoint is ONE dotted key, `mcp_servers.<name>` (keeps the user's servers), its token in `http_headers`.
- Every thread config switches codex's own question tools off (`CODEX_USER_INPUT_TOOLS_KEY`): `request_user_input_async` raises no request, so its question would reach no card.
- codex runs the user's `PermissionRequest` hooks BEFORE it raises an approval. A turn with an approval mode (`auto` included: a live process is re-moded, never respawned) asks `hooks/list` first and switches those hooks off in the thread config only: never an administrator's (`isManaged`), never the user's other hooks, never their files. geniro's card is the one approver. A refused listing opens the thread without it and says so.
- `acceptEdits` auto-accepts a file change only if every path and move target is inside `cwd` by `utils/write-containment.ts` (both readings) and has no other hard links; anything else is a card.
- Fast mode is `turn/start`'s `serviceTierForTurn`, never `serviceTier` on the thread, which sticks and reaches the user's own `codex resume`. A Fast turn is priced at `CODEX_FAST_PRICE_FACTOR` × list; sub-agents stay at list.
- With no model picked on a ChatGPT sign-in, a model `model/list` does not offer is replaced by the list's default with an info notice (`CodexSession.substituteModel`). Any doubt keeps codex's own choice.
- One process holds a thread: a refused resume (`active writer`) retries, then FAILS naming the holder. Never start a fresh thread there; it would replace the run's session.
- MCP listing is a dialogue over an ephemeral thread, never `codex mcp list --json`. Which servers get a switch: `daemon-mcp-config.md`.
- codex's own code mode is per model and cannot be switched off; `codeModeCallIdPrefix` tells a script's calls apart by id (`exec-…`), per call.

## Skills

- A skill typed as `/name` is sent as a structured `{type:"skill", name, path}` input ahead of the untouched text, with the path exactly as `skills/list` reported it (no realpath); codex never loads one from the text. No match, a disabled skill or a failed lookup sends plain text; the turn never fails on it. `turn/steer` loads no skill.
- `/compact` is decided before the lookup, and a name geniro reserves (`codexReservesCommandName`) is neither looked up nor listed.

## Steering

- An ACCEPTED `turn/steer` is only queued: it counts as delivered once its `userMessage` item arrives. A turn or process that ends without it reports `follow_up_dropped`; so does a refused steer, with codex's words as `reason`. A refusal after the turn's ending went out, or of a message with no row, posts a notice quoting the message instead.
- The turn's ending is HELD while a steer is unanswered (`CODEX_STEER_ANSWER_GRACE_MS`), so the drop lands ahead of the terminal. While a steer's fate is unknown, a Stop closes with `CODEX_STOP_CLOSE_GRACE_MS`.
- An open `wait` collab call announces the turn held (`turn_held`).

## Commands and late work

- Every command is a unit of work keyed by its item id (`CodexSession.commandUnits`), from `item/started` to codex's own completion; only events are read, the background-terminal listing is not polled.
- A command codex holds in its process store becomes background only when its turn ends `completed` or `failed` with it still running. Its late result carries `endsBackgroundWork`, so it never restates a settled run. A sub-agent's command is its delegate's own (`ownedByDelegate`).
- `turn/interrupt` does not end a running command: a stopped turn terminates its OWN items through `thread/backgroundTerminals/list` + `terminate`, matched by `itemId`; never an earlier turn's terminal, never `clean`. One that could not be ended is named in a warning notice.
- Stopped and failed turns are fenced (`endedTurns`): their late items do session bookkeeping only, never text, tool or plan rows. A COMPLETED turn is not: its late items are tracked in `lateToolItems` and end with `late_work_ended`; one still running after `CODEX_LATE_COMMAND_BACKGROUND_MS` moves to the background. That window runs on awake time and pauses while the command's card waits.
- Sub-agent spend (`CodexSubagentSpend`) is folded into the turn that ends and marked billed; stopped and failed turns carry usage on `turn_cancelled` / `error`.