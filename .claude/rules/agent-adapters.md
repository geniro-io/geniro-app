---
description: CLI agent adapters — what is an adapter's fact, the base class, the call surface, credentials, approvals
paths:
  - "apps/daemon/src/v1/agents/adapters/**"
  - "apps/daemon/src/v1/agents/agents.module.ts"
  - "apps/daemon/src/v1/agents/**/agent-adapter*"
  - "apps/daemon/src/v1/agents/**/approval-option*"
  - "apps/daemon/src/v1/agents/**/card-questions*"
---
# Agent adapters

Every fact about a specific CLI lives in its `adapters/<name>/` directory, as a field of its `AdapterConfig` or behind an abstract method of `AgentAdapter` (types: `adapters/adapter.types.ts`). Nothing else in the daemon branches on which agent it is talking to.

## The rule

- Argv, wire shapes, skill locations, flags, self-reports and missing features are adapter facts. An `if (agent === 'claude')` elsewhere is a missing config field or method.
- A value that differs per CLI → a field set in `getConfig()` and read by ONE concrete implementation on the base, no overrides. A mechanism that differs → an abstract method.
- A missing feature is declared with its reason and what was checked (`handoff: { kind: 'unavailable', reason }`).
- Before building on a CLI flag, env var or subcommand, run a throwaway invocation proving it has the EFFECT the feature needs; `--help`, `strings` and vendor docs prove only that the name exists.
- Consumers compose, adapters know: a service decides when to ask and what to do with the answer, never how to ask.
- For a new agent use its ACP server if it has one: compose `adapters/acp/`, never copy the protocol. Use a proprietary mode only when ACP is unavailable, and say so in the doc block.

## The base class

- A subclass supplies `getConfig()`, `buildArgs`, `mapMessage`, `listModels`; other hooks default to "this CLI has no such thing" and are documented where they are declared.
- `prepareTurn` returns a disposer the base runs exactly once on any settle path. claude's per-turn `--mcp-config` file (0600) lives and dies there, so the call token never rides argv.
- `createTurnDriver`: protocol state lives on the per-turn driver, never on the adapter; one adapter instance serves concurrent turns.
- `buildFollowUpPayload` must be honest: true for a write that never reached the agent drops the user's message. An override also sets `keepStdinOpen`.
- `start()` is the only spawn path for a turn and `runCommand()` for everything else; never call `spawn` / `execFile` directly.
- Adapters never throw HTTP exceptions; return a discriminated result for the owning module to map.
- An adapter that probes its approval modes overrides `currentApprovalSupport` / `settledApprovalSupport` / `approvalProbe` together.

## The call surface

- Every adapter hands its CLI `input.mcpEndpoint` and registers each `input.mcpGateway` server beside it, the same way; the executor assumes it with no capability gate. Switching a CLI's own copy off never reaches the `geniro_<name>` one. grok's loading of them is unmeasured.
- Build instruction text only with `composeSystemPrompt(input, granted)`, passing whether YOUR delivery of the MCP tools succeeded: naming `call_agent` to an agent without it silently skips its callees.

## Sentences an adapter publishes

- Name the CLI by `identity.shortName` (Claude, Codex, Grok, Cursor), never the lowercase binary, and the product as Geniro. A command or a file the user could type stays in code font. Log lines stay lowercase. `adapters/adapter-user-text.spec.ts` checks it.

## Layout

- A file named after one CLI never lives outside that CLI's directory; adapter-agnostic helpers in `adapters/utils/` never name one CLI's paths.
- A protocol several CLIs could speak gets its own agent-agnostic directory. Keep the session (process, transport, pending replies) separate from the per-turn driver.
- Constants are named exports in `<name>.const.ts`; a fact only `getConfig()` reads is written inline there.
- Name agents with `AgentKind`, never a bare string. Per-agent state is keyed by agent as well as subject.
- The testable unit is process-free: a pure mapper in `<name>/utils/`, or the driver for ACP.
- Adapters are factory providers in `agents.module.ts`; the options bag is a test seam, not a DI token.

## Credentials

- Register `auth.isolatedEnvKeys` through `registerEnvIsolation` (called by `AgentAdapterRegistry`, never the constructor); `buildEnv` hands back only the adapter's own `auth.inheritedEnvKeys`. Never un-strip one because geniro merely inherits it from the user's shell (`apps/daemon/AGENTS.md` → _Child processes_).

## Questions, approvals, withheld commands

- An adapter whose CLI asks questions stamps `questions` (`CardQuestion[]`) on its `approval_request` through the shared `cardQuestions` limits; the renderer never parses a CLI's question payload.
- A secret answer carries `secret: true` and is delivered only through `deliverApprovalAnswer`; a callee's secret question goes to the user's card, not its caller. Only a CLI's own question tool can mark an answer secret.
- Remembered approvals are `options` (`ApprovalOption`) built from what the CLI offered on that request and labelled by the scope geniro actually gives (`approvalOptionLabel`). Offer a scope only after a throwaway run proved the CLI stops asking under it. An auto-approval passes no option, so nothing the daemon decides alone is remembered.
- A CLI's slash command that would take a decision Geniro owns (an approval mode) is declared in `AdapterConfig.withheldCommands`: never offered (`reservesCommandName`), refused to the user by the one check `refuseWithheldCommand`, and defused in every other prompt by the base (`withWithheldCommandDefused`).