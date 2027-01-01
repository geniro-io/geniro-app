---
description: Grok Build transport — launch argv and env, the vendor notification prefix, the account refusal, and which features are built without a live turn
paths:
  - "apps/daemon/src/v1/agents/adapters/grok/**"
  - "apps/daemon/src/v1/agents/utils/withheld-commands*"
---
# Grok Build adapter

`adapters/grok/` composes the shared ACP client (`daemon-cursor-acp.md`).

## Launch

- Vendor notifications arrive as `_x.ai/…` (the docs spell `x.ai/…`); match them through the one prefix constant.

## Withheld command

- `/always-approve` would switch grok's prompts off under Geniro's approval mode, so it is the one `withheldCommands` entry. Every path that takes a user's message, for any CLI the message may reach, refuses one that OPENS with it (`refuseWithheldCommand`) before anything is written. Text no user typed in that moment reaches grok defused behind a line from Geniro.

## Account refusal

- grok's own agent is woken by its background work; geniro holds and wakes nothing for it, so `backgroundWork.agentNote` stays null.

## Built without a live turn

The recorded exception to "prove the effect first" (`agent-adapters.md`): no turn could run on the team's account. Re-check each item once an account can run a turn; a figure found wrong is fixed then.

- From the docs, NOT confirmed: approval posture (`_meta.yoloMode`, `_meta.autoMode`), `reasoning_effort`, `/compact`, instructions through `_meta.rules`, `session/list` and `session/load`, tokens from `_meta.usage`, spend from `grok usage <session-id>`, plan limits from `grok usage --json`, sub-agent blocks from `spawn_subagent`, a background command's end waking grok's agent, that a `/always-approve` inside a message is not run, that the other built-ins change no approval.
- `autoReview` is a one-way door in team YAML: `ApprovalModeSchema` only widens, so no later release may remove it.
