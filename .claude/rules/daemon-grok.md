---
description: Grok Build transport — launch argv and env, the vendor notification prefix, the account refusal, and which features are built without a live turn
paths:
  - 'apps/daemon/src/v1/agents/adapters/grok/**'
---

# Grok Build adapter

`adapters/grok/` composes the shared ACP client (`daemon-cursor-acp.md`).

## Launch

- Argv `agent --no-leader stdio`. Updates are off by `GROK_DISABLE_AUTOUPDATER=1` (there is no flag); grok's own question card by `GROK_ASK_USER_QUESTION=0`.
- A named configuration is a folder, passed as `GROK_HOME` to sign-in, probes and every run.
- Credential env keys are the adapter's `auth` keys, inherited by grok only and never by another CLI.
- Vendor notifications arrive as `_x.ai/…` (the docs spell `x.ai/…`); match them through the one prefix constant.

## Withheld command

- `/always-approve` would switch grok's prompts off under Geniro's approval mode, so it is the one `withheldCommands` entry (`agent-adapters.md`). A user's message that OPENS with it is refused `COMMAND_WITHHELD` by `refuseWithheldCommand` before anything is written, for every CLI the message may reach: every chat send, a team run's first message and every later one, over members and pool members. Text no user typed in that moment reaches grok defused behind a line from Geniro. A mention elsewhere in the text passes as written.
- grok's other built-ins switch no approval mode.

## Account refusal

- An account whose Cursor team is not unified with Grok Build gets `-32602` "Permission Denied…" on every prompt. The turn fails with the reworded sentence and the `service-refusal` recovery (no Retry). Nothing is remembered: the next message tries again.
- grok's own agent is woken by its background work; geniro holds and wakes nothing for it, so `backgroundWork.agentNote` stays null.

## Built without a live turn

The recorded exception to "prove the effect first" (`agent-adapters.md`): no turn could run on the team's account. Re-check each item once an account can run a turn; a figure found wrong is fixed then.

- From the docs, NOT confirmed: approval posture (`_meta.yoloMode`, `_meta.autoMode`), `reasoning_effort`, `/compact`, instructions through `_meta.rules`, `session/list` and `session/load`, tokens from `_meta.usage`, spend from `grok usage <session-id>`, plan limits from `grok usage --json`, sub-agent blocks from `spawn_subagent`, a background command's end waking grok's agent, that a `/always-approve` inside a message is not run, that the other built-ins change no approval.
- Not built, the docs describe no source: a sub-agent's inner steps, the context breakdown, grok's own question card, a window or auto-compaction control, a list price.
- `autoReview` is a one-way door in team YAML: `ApprovalModeSchema` only widens, so no later release may remove it.
