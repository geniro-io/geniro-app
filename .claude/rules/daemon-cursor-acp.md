---
description: ACP and cursor transport — the throwaway config dir, named configurations, ACP sessions, instruction delivery
paths:
  - "apps/daemon/src/v1/agents/adapters/acp/**"
  - "apps/daemon/src/v1/agents/adapters/cursor-acp/**"
  - "apps/daemon/src/v1/agents/adapters/utils/**"
---
# ACP and cursor transport

`adapters/acp/` is shared by cursor ("Cursor (legacy)" in the UI) and grok (`daemon-grok.md`).

## Sessions

- One process per conversation; never go back to one per turn, and never tell agents not to background work.
- `AcpSession` holds only what outlives a turn (transport, protocol ids, latest config reply, delivered instructions); everything else lives on a fresh `AcpTurnDriver`.
- Every turn emits its `session`; a turn that compacts emits a second (`daemon-auto-compaction.md`). A refused `session/load` degrades to a notice plus `session/new`.
- Model and parameter frames go ONE AT A TIME, each after the previous reply. cursor's prompt waits for the last reply (`promptAwaitsConfig`), and goes out with a notice when a frame is refused or times out. A parameter is skipped only when THIS session's latest reply already reports the value (`skipUnchangedParameters`, cursor only), never because the previous turn asked for it.
- Pick the model frame from what the agent advertised (`configOptions` / `configId`, or the legacy `models`), never from a version. `cursor-agent models` is never the picker source. `AcpSession.currentModelId` is the agent's confirmed model, never the requested one.
- Max Mode is written explicitly every turn, ON or OFF; null reads as ON. Never map window sizes in geniro.
- A turn naming no mode restores the default.
- Stop is `session/cancel` with a 5 s kill fallback; `cursor-agent acp` ignores EOF.
- Sub-agent sessions: declare `subagents` only under `clientCapabilities._meta`. Route only announced child ids; drop a child with no readable launching call. A message queues while a background sub-agent runs.

## Follow-ups

- A mid-turn follow-up interrupts: cancel, await the stopped prompt's reply (bounded by `INTERRUPT_ACK_DEADLINE_MS`), then prompt. Parked requests are answered `cancelled`; open tool calls close as interrupted. Cursor forgets a prompt stopped before the agent's first step, so the turn's prompt and any unread follow-up the saved conversation lacks go out again with the new one or with a resume, never when the stop was not confirmed.
- An unread follow-up belongs to the prompt it went out in (`SentFollowUp`): only output or an ordinary answer to that prompt, or to a later one whose conversation is known to hold it, says it was read. A read one the saved conversation lacks goes out again too, until the agent has acted on it: Cursor also forgets a prompt cut off after its first words. One whose fate cannot be told (a picture alone, a CLI whose conversation cannot be read) is neither called read nor sent again, and every ending of the turn reports what is still unread `follow_up_dropped`, a message the agent only began on included when the saved conversation lacks it. Beside a prompt that never confirmed it stopped, output says nothing either way: a message is read only by an ordinary answer to its own prompt, and neither it nor the task is sent again with a later message.
- One sent before the turn's own prompt went out rides in that prompt, as a block after the task, and is part of it wherever the prompt is composed again (`openingFollowUps`). Beside a slash command, or as one, it is refused and waits for the turn's end.
- Never drop an accepted follow-up silently: every path that empties `queuedFollowUps` without sending emits `follow_up_dropped` with the `deliveryId`s AHEAD of the turn's terminal. A `message_agent` id is recorded undelivered by the broker instead; a dropped broker tell or wake is never a user row and is delivered again after the turn when it carries `redeliver`. A team follow-up reads not sent only once every root it went to dropped it.

## The cursor profile

- Each turn runs under a throwaway `CURSOR_CONFIG_DIR` seeded from the user's `cli-config.json` only. Never copy or symlink `mcp.json`. `acp-sessions` links to `<userData>/cursor-sessions`, never nested in `cursor-profiles` (swept at boot).
- A non-`auto` turn writes `approvalMode: "allowlist"` and `autoAcceptWebSearch: false`; failing to write that fails the turn. Whether a turn asks is part of `sessionKey`.
- cursor has no `acceptEdits`: a stored one asks exactly like `ask`; never auto-approve under it.
- **Named configurations** (`utils/cursor-account.utils.ts`): `CURSOR_CONFIG_DIR` never moves the account. Sign-in, sign-out and the login probe run with `HOME=<dir>` and `AGENT_CLI_CREDENTIAL_STORE=file`. A run never moves `HOME`: it gets `AGENT_CLI_CREDENTIAL_STORE=memory` plus that file's token as `CURSOR_AUTH_TOKEN`, never the token alone (outside the memory store the CLI writes it over the Keychain login). A signed-out profile still gets the memory store, so it fails instead of borrowing the default account. The seeded `cli-config.json` takes the profile's `authInfo`, or none, never the default account's. The token is registered as a secret. MCP sign-in never takes the profile.

## Folder trust

- `--trust` is passed only for a folder geniro made for agents to work in (`isOwnWorkFolder`, `utils/own-work-folders.ts`, the one list; a new such folder joins it) and for a probe's throwaway folder. Trusting any other folder is the user's decision, given by the **Trust this folder** press. Never `--yolo` or `-f`: they also stop the CLI asking before commands.
- A probe runs under a throwaway `CURSOR_DATA_DIR`, since `--trust` writes a marker there; `seedCursorDataDir` links the markers of trusted folders above the cwd.
- A refusal ends the turn with a plain sentence and is not retried as a fresh session. The press re-runs what was refused with `AgentTurnInput.trustedFolder`, and `--trust` is passed only when the turn's real cwd is exactly that path. The path is the one the daemon put on the refused row; a client sends the row's seq or the call's id, never a path. geniro stores no trust.
- `cursorProjectKey` drops every letter but Latin ones, so one press can trust more than its folder: `trustReach` finds how far, and `untrustedFolder.press` / `consequence` must say it.
- A press on a row that names no refused folder is `409 FOLDER_NOT_REFUSED`; once the user wrote again or that agent worked since, `FOLDER_TRUST_STALE`. On a call: `daemon-team-calls.md`.

## Results, permissions and failures

- A tool call closed `completed` whose permission geniro did not grant (Deny, auto-deny, `cancelled`, no matching option) is an error row (`refusedToolCalls`, `REFUSED_TOOL_RESULT`); a later allow clears the mark.
- A permission request says what it asks about in itself, never in `rawInput`: an MCP call's arguments are fenced JSON in `content`, a file change is a `diff`, everything else names its one argument in the title (`readCursorPermission`). What was announced for the call earlier may be half written, so it never replaces what the request says. Arguments that are absent or unreadable are said so on the card (`inputNote`), never guessed.
- cursor never forwards an MCP call's answer (`{success: true}`). For geniro's own server and gateway servers the daemon files the result in `HostToolResultLedger` and the settle reads it back by endpoint, tool and canonical arguments; when waiting matches disagree nothing is handed out. For a server cursor reaches itself the answer cannot be saved.
- An MCP error result makes the row an error although the CLI said `completed`; a body without `content` is never read as one.
- A `pending` tool call with empty arguments is held until refined. An MCP call cursor announced as `MCP: tool` is not written until an update names it, whatever is asked or started meanwhile, its own permission request included, which comes before the name in `auto` too (`unnamedToolCall`): the rows of the script it runs are filed by that name. One still unnamed when the turn ends, is stopped or loses its process is written then, with a result.
- cursor runs a call and announces it from two streams nothing keeps in step, so where it asks no permission (`approvalMode: unrestricted`, an allow rule) a script can reach geniro before its call is named: its first row waits for the call (`mcp.callAnnouncedWithinMs`).
- Self-reported failures (`AcpAgentFailureProtocol`) need both anchors, prefix and error class; they settle `error` INSTEAD of `turn_complete` and never reach `finalText`. One the agent then talks past is forgotten (`forgetOutlivedFailure`). Transient drops resume up to 3 times, re-sending the prompt unless the saved conversation holds it (`requestSaved`).
- On a failed request open tool calls close `CUT_OFF_TOOL_RESULT`; watchable delegations are adopted, never relaunched.
- `create_plan` / `generate_image` are declined `-32601`; `create_plan` is READ first, since its todos are the plan's `task_list` snapshot. Never reintroduce the `-p` cursor adapter, its `.cursor/mcp.json` merge or its trust probe.
- `reasoning_delta` and `tool_compose` are ephemeral; `tool_compose` carries a tool name and a byte count, never arguments.

## Reading cursor's own files

- Context: open `store.db` read-only through `node:sqlite`, never write it. Categories must sum exactly, else null; never estimate from the transcript.
- Running commands come from `<data dir>/projects/<slug>/terminals/<id>.txt` (`cursor-terminals.utils.ts`): the process table shows neither heredocs nor compound lines, and `AwaitShell` sends no ACP frame at all. A record counts only while its pid runs under this CLI.