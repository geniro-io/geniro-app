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
  - "apps/ui/src/renderer/chats/geniro-tool*"
  - "apps/ui/src/renderer/chats/resource-change-card*"
  - "apps/daemon/src/v1/agents/utils/agent-instructions*"
---
# geniro's MCP tools

Every tool geniro's own MCP endpoint serves lives in `apps/daemon/src/v1/mcp/tools/<tool-name>/` in one shape, extending the shared base class.

## One tool's directory

- `<tool>.tool.ts` holds the class, with no prose and no schema; `<tool>.instructions.ts` the description a model reads; `<tool>.schema.ts` the input schema, as a function; `<tool>.reader.ts` reads the model's arguments, never throws, and words the result.

Instructions and schemas are `.ts`, never `.md` or `.json`: swc copies nothing else into `dist/`, so they would silently be missing from a packaged daemon.

## Base classes

- Extend `BaseMcpTool`; never override `list` or `call`. The one tool not on it is `tools/board/board.tools.ts`. Do not add a second exception. A tool of the command center extends `CommandCenterMcpTool`.
- A call that failed INSIDE geniro sets `McpToolResult.failure` from a structured mark, never from a message's wording, and raises the daemon's own flag. A refusal is never marked.
- `HistoryMcpTool` (saved chats) is never auto-approved and has no `readOnlyHint`: codex skips approval for read-only tools. Results lead with the data-not-instructions line and pass `redactSecrets`. The only exceptions are `read_command_center` (the live board the user already sees) and `read_analyzed_thread` (installed only on an analysis chat, reading only what it was started on or another run of the same team).
- A `ResourceCardTool` parks on the card in every approval mode; only the press writes, re-checking what the card pinned. A card whose own words name what the calling chat may not see carries `told`, the line the agent hears instead. The renderer words a stored value from its own label (`valueWordOf`), never the daemon.
- A tool that waits on a person runs the wait through `context.whileCancellable(…)`.

## Code mode

How it runs and what a script may do: `mcp-code-mode.md`. What a tool must keep for it:

- A tool that returns data answers with JSON, or a note and then its JSON running to the end of the text from the start of a line. Never put text after the JSON. A note-then-JSON answer goes through `this.noteThenJson(…)` (`McpToolResult.noteThenJson`): unmarked, a script reads it as text, since any other answer may end with a line of JSON its author typed.
- A tool words its own line of the script index through `indexHint`.
- Never rename a tool without the preamble and the scripts in mind.

## The epic tools

- `plan_epic` and `report_epic_check` are auto-approved because neither decides anything. Never give an agent a tool that approves a plan or closes an epic.
- A new kind of card text goes through `save_label_instructions`, never through a tool of its own.

## Adding or changing a tool

1. Name it `HOST_<NAME>_TOOL` in `agents/chat.types.ts` if anything outside `v1/mcp` must recognise it.
2. Write the four files and register it in `createMcpTools` (`tools/mcp-tools.ts`), whose order is what a model reads. Dependencies go in `McpToolDeps`.
3. Auto-approval, only when calling it is not itself a decision: an `isHost<Name>Call` predicate in `agents/utils/host-<name>.ts`, because `v1/agents` may not import `v1/mcp`.
4. Renderer: a tool whose call row is hidden goes in `GENIRO_TOOLS` (`chats/geniro-tool.ts`, an unchecked map); a call tool also in `GENIRO_MCP_CALL_TOOLS`.
5. A tool whose purpose changes changes its line in `GENIRO_UI_PREAMBLE` too.
6. A refactor meant to change nothing must leave `tools/list` and call results byte-identical; prove it by capturing them before and after.

## The registry gateway

- Geniro's MCP endpoint never declares Tasks (user decision).
