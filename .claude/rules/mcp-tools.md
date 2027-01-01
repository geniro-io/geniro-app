---
description: geniro's own MCP tools — one module, one directory per tool, a shared base class and interface
paths:
  - "apps/daemon/src/v1/mcp/*.ts"
  - "apps/daemon/src/v1/mcp/controllers/**"
  - "apps/daemon/src/v1/mcp/services/**"
  - "apps/daemon/src/v1/mcp/tools/**"
  - "apps/daemon/src/v1/mcp/utils/**"
  - "apps/daemon/src/v1/agents/utils/host-*.ts"
  - "apps/daemon/src/v1/agents/chat.types.ts"
---
# geniro's MCP tools

Every tool geniro's own MCP endpoint serves lives in `apps/daemon/src/v1/mcp/tools/<tool-name>/` in one shape, extending the shared base class. (A CLI's slash-command skills, `SkillsService`, are not covered.)

## One tool's directory

- `<tool>.tool.ts` — the class: `name`, when it is offered, what a call does. No prose, no schema.
- `<tool>.instructions.ts` — the description a model reads. `<tool>.schema.ts` — the input schema, as a function so each listing gets a fresh object.
- `<tool>.reader.ts` — reads the model's arguments defensively (never throws; zod through `tools/tool-args.ts`) and words the result, with `<tool>.reader.spec.ts` beside it.

Instructions and schemas are `.ts`, never `.md` or `.json`: swc copies nothing else into `dist/`, so they would silently be missing from a packaged daemon.

## Base classes

- Extend `BaseMcpTool`: fill `isOffered`, `instructions`, `inputSchema`, `run`; never override `list` or `call`. The one tool not on it is `tools/board/board.tools.ts` (the tasks module owns it). Do not add a second exception.
- A call that failed INSIDE geniro sets `McpToolResult.failure` from a structured mark, never from a message's wording, and raises the daemon's own flag. A refusal is never marked. A refusal the agent fixes by sending something else answers `isError`; a channel that cannot show the card is an outcome.
- `CallMcpTool` (agent-to-agent calls), `MemoryMcpTool` and `KnowledgeMcpTool` (offered while the user has the store on, refused at call time once it is off, identity from the service, never the arguments, and so the place, but for the chats that may name another (`daemon-knowledge.md`); auto-approved, the write rules living in the service), `BrowserTool` (the `browser_*` family; `tools/browser-shared/` is the one directory that is not a tool).
- `HistoryMcpTool` (saved chats): never auto-approved and no `readOnlyHint` (codex skips approval for read-only tools). Results lead with the data-not-instructions line and pass `redactSecrets`. Two recorded exceptions: `read_command_center` (the live board the user already sees, on a turn of the manager's or, for its own project, a project chat's) and `read_analyzed_thread` (installed only on an analysis chat, reading only what it was started on or another run of the same team, held by the daemon's slug).
- `ResourceCardTool` (`save_project`, `delete_team`, `save_settings`, `knowledge_manage`, the MCP registry's writes, …): the owning module's `ResourceCardAdapter` runs the write's own checks — one that would fail is refused with no card — and parks on the card in every approval mode; only the press writes, re-checking what the card pinned. A tool may fill the caller's own scope into the arguments in `withCaller`, after the reader and before the adapter. A card whose own words name what the calling chat may not see carries `told`, the line the agent hears instead of its `summary`. A `macOnly` card takes its Approve from the Mac only. A `save_settings` card is written by the window that won it: only that socket's `card_report` counts, and with none in `CARD_REPORT_WAIT_MS` the agent is told the change is unconfirmed, never saved. A card names a CLI profile through `profileName`, and the agent sends one only as a `<set:digest>` token. The renderer words a stored value from its own label (`valueWordOf`), never the daemon.
- A tool that waits on a person runs the wait through `context.whileCancellable(…)`.

## Code mode

Every tool a caller would be listed is also a function `geniro.<name>(input)` of `execute`. How it runs and what a script may do: `mcp-code-mode.md`. What a tool must keep for it:

- A tool that returns data answers with JSON, or a note and then its JSON running to the end of the text from the start of a line. Never put text after the JSON. A note-then-JSON answer goes through `this.noteThenJson(…)` (`McpToolResult.noteThenJson`): unmarked, a script reads it as text, since any other answer may end with a line of JSON its author typed.
- A tool words its own line of the script index through `indexHint`; the index has a hard ceiling (`EXECUTE_INDEX_BUDGET_CHARS`), because the CLI cuts a description past it.
- Never rename a tool without the preamble and the scripts in mind.

## The epic tools

- `plan_epic` and `report_epic_check` reach the tasks module through `EpicToolsBroker` and are auto-approved (`isHostEpicCall`), because neither decides anything: the first writes a proposal only a person approves, the second is refused `CHECK_ONLY` from any run but the check's own. Never give an agent a tool that approves a plan or closes an epic.
- A refusal is an outcome with its code and saves nothing; the rules themselves are `daemon-epics.md`.
- `save_label_instructions` writes a type's instructions too: exactly one of `label` and `type`. A new kind of card text goes through it, never through a tool of its own.

## Adding or changing a tool

1. Name it `HOST_<NAME>_TOOL` in `agents/chat.types.ts` if anything outside `v1/mcp` must recognise it.
2. Write the four files and register it in `createMcpTools` (`tools/mcp-tools.ts`), whose order is what a model reads. Dependencies go in `McpToolDeps`.
3. Auto-approval, only when calling it is not itself a decision: an `isHost<Name>Call` predicate in `agents/utils/host-<name>.ts`, because `v1/agents` may not import `v1/mcp`.
4. Renderer: a tool whose call row is hidden goes in `GENIRO_TOOLS` (`chats/geniro-tool.ts`, an unchecked map); a call tool also in `GENIRO_MCP_CALL_TOOLS`.
5. Description audit (`mcp-server.service.spec.ts`): every tool says when to use it, a card tool when not to, and overlapping tools name each other.
6. Name it in `GENIRO_UI_PREAMBLE` by the situation it is for, in the same change (claude lists MCP tools by name only), or exempt it in `PREAMBLE_EXEMPT` with the reason. A tool whose purpose changes, or that is renamed or removed, changes its line too.
7. A refactor meant to change nothing must leave `tools/list` and call results byte-identical; prove it by capturing them before and after.

## The registry gateway

- `McpController` also serves Geniro's registry servers, one route per server (`mcp-registry.md`); nothing of it lives under `tools/`. Both routes answer either protocol era through `utils/mcp-http-exchange.ts`. The endpoint never declares Tasks (user decision).
- A tool name that would pass 64 characters is listed shortened with a hash suffix and mapped back on the call.