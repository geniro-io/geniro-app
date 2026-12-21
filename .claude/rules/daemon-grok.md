---
description: Grok Build transport — launch argv and env, the vendor notification prefix, the account refusal, and which features are built without a live turn
paths:
  - "apps/daemon/src/v1/agents/adapters/grok/**"
---

# Grok Build adapter

The `grok` adapter (`adapters/grok/`) composes the shared ACP client in `adapters/acp/`, beside `CursorAcpAdapter`. Cursor's transport rules stay in `daemon-cursor-acp.md`.

## Launch

- Argv `agent --no-leader stdio`. `grok agent` has no `--no-auto-update` flag (it answers "unexpected argument"); updates are off by the env `GROK_DISABLE_AUTOUPDATER=1`.
- Env `GROK_ASK_USER_QUESTION=0`: grok's own question card is off, and agents ask through geniro's `ask_user_question`.
- A named configuration is a folder, passed as `GROK_HOME` to sign-in, the probes and every run of that configuration.
- Credential env keys, inherited by grok only and never by another CLI: `XAI_API_KEY`, `GROK_CODE_XAI_API_KEY`, `GROK_BUILD_API_KEY`, `GROK_BUILD_AUTH_TOKEN`, `GROK_BUILD_AUTH_TOKEN_FILE`, `GROK_BUILD_SERVICE_ACCOUNT_KEY`.

## Commands

- grok 2.0.25 sends its built-ins in `available_commands_update` after `session/new` (seen live, no turn): `compact`, `always-approve on|off` ("skip all permission prompts"), `memory`, `flush`, `dream`, `context`, `hooks-trust`, `hooks-list`, `hooks-add`, `hooks-remove`, `hooks-untrust`, `plugins`, `reload-plugins`, `session-info`, `feedback`, then workflows and skills.
- `always-approve` is the one `AdapterConfig.withheldCommands` entry: it would switch grok's own permission prompts off under Geniro's approval mode. It is left out of the `/` menu by the one rule for a name the menu never offers (`AgentAdapter.reservesCommandName`, which `SkillsService` reads and an override keeps) and served on `GET /v1/capabilities` → `withheldCommands`, so the composer refuses it with `GROK_ALWAYS_APPROVE_REASON` instead of calling it unknown, for a team over every member and pool member of the team (`seatsOf`), as the daemon refuses it, not only the lead its `/` list asks. A user's message invoking it is refused `COMMAND_WITHHELD` by ONE check, `refuseWithheldCommand` (`agents/utils/withheld-commands.ts`), asked of every CLI the message may reach, before anything is written: `ChatService.sendMessageOnce` (every chat send — a message, a follow-up into a running turn, Send now, the queue, Retry, a card's or a schedule's start, a button press) and `TeamExecutorService` for a new run's first message (`startRun`, over the effective team's members and pool members) and every later one (`assertRunTakesMessage`: a message to the run or into a call, over the run's team copy, frozen first through `RunTeamService.teamOf` for a run made before runs kept one). Text no user typed in that moment — a call's brief, a thread message joined into a live team turn, a stored message replayed by a team Retry — reaches grok behind a line from Geniro instead (`withWithheldCommandDefused`, in `AgentAdapter.startSession`, `startTurn` and both follow-up paths). Only a command that OPENS the text is refused or defused: ACP sends a command as a prompt that opens with `/name`, so a mention elsewhere is passed as written; whether grok reads one there is unmeasured (no turn can run on this account).
- The other built-ins switch no approval mode: memory and context commands read or write grok's own memory and session facts; `hooks-*` trust or list hook files, whose declared decisions are `deny` and `block` only (`initialize` `_meta["x.ai/hooks"]`), so a hook can refuse a tool call and never approve one; `plugins` / `reload-plugins` load plugins from disk. Their live effect over ACP is unmeasured.

## Vendor notifications

- Grok's extension methods arrive with a leading underscore: `_x.ai/session_notification`, `_x.ai/session/prompt_complete`, `_x.ai/models/update`. The docs spell them `x.ai/…`; match the underscored names through one prefix constant.

## Account refusal

- An account whose Cursor team is not unified with Grok Build gets JSON-RPC `-32602` with `data` "Permission Denied: Grok Build isn't available for this account yet." on every prompt. Grok also sends it as `_x.ai/session_notification` `turn_completed` with `stop_reason: "error"`.
- The turn fails with that sentence reworded to start "Grok isn't available for this account yet.", without its "Permission Denied:" category or the driver's "acp prompt failed:", followed by "An admin of your Cursor team has to unify the team with Grok Build first. Until then, use Cursor." The error carries the `service-refusal` recovery, so its row offers no Retry. Nothing is remembered: the next message tries again.
- A background command or sub-agent is described to grok's agent by grok's own tools, which say its end wakes the agent; geniro holds and wakes nothing for grok, so `backgroundWork.agentNote` stays null.

## Evidence classes

- **L — seen live** on grok 2.0.9, with no turn: `initialize`; the `session/new` reply (modes `default`, `plan`, `ask`; models; configOptions `model`, `reasoning_effort`, `fast`); `session/set_config_option` for `model`; `grok whoami --format json`; `grok --version`; `grok update --check --json`; `grok usage --json`, which answers `{"status":"managedByTeam"}` on this account; the refusal frames; "Authentication required" when signed out.
- **D — built from Grok's docs, NOT confirmed on a live turn.** Re-check each one once an account can run a turn:
  - approval posture: `_meta.yoloMode` (auto) and `_meta.autoMode` (Auto review) on the session;
  - reasoning effort: `session/set_config_option` with `reasoning_effort`;
  - geniro's `/compact`;
  - Geniro's instructions through `_meta.rules`;
  - session listing and history: `session/list`, `session/load`;
  - per-turn tokens from the prompt reply's `_meta.usage`;
  - spend per conversation from `grok usage <session-id>` (`costUsdTicks`, 10^10 per USD), polled like Cursor's account spend;
  - plan limits from `grok usage --json`;
  - sub-agent blocks: a `spawn_subagent` tool call opens one, and its result closes it;
  - a background command's end wakes grok's own agent, so geniro starts no wake turn.
- **N — not built: the docs describe no source for these.** A sub-agent's inner steps; the per-category context breakdown; grok's own question card; a context-window or auto-compaction control; whether a backgrounded command is reported as running over ACP (geniro finds detached commands from the process tree instead); a public list price.

## Built without a live turn

- `agent-adapters.md` builds a flag or env var only after a throwaway run proves its effect. This adapter is the recorded exception: no turn could run on the team's account, so every D item stays listed here until a live turn on a unified account re-checks it. A D figure found wrong is fixed then.

## Team YAML

- `autoReview` is a one-way door in team YAML: `ApprovalModeSchema` only widens, so no later release may remove it.
