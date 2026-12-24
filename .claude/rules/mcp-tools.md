---
description: geniro's own MCP tools — one module, one directory per tool, a shared base class and interface
paths:
  - "apps/daemon/src/v1/mcp/**"
  - "apps/daemon/src/v1/agents/utils/host-*.ts"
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
- `HistoryMcpTool` (saved chats): never auto-approved and no `readOnlyHint` (codex skips approval for read-only tools). Results lead with the data-not-instructions line and pass `redactSecrets`. Two recorded exceptions: `read_command_center` (the live board the user already sees, on the manager's turn only) and `read_analyzed_thread` (installed only on an analysis chat, reading only what it was started on or another run of the same team, held by the daemon's slug).
- `ResourceCardTool` (`save_project`, `delete_team`, `save_settings`, `knowledge_manage`, the MCP registry's writes, …): the owning module's `ResourceCardAdapter` runs the write's own checks — one that would fail is refused with no card — and parks on the card in every approval mode; only the press writes, re-checking what the card pinned. A tool may fill the caller's own scope into the arguments in `withCaller`, after the reader and before the adapter. A card whose own words name what the calling chat may not see carries `told`, the line the agent hears instead of its `summary`. A `macOnly` card takes its Approve from the Mac only. A `save_settings` card is written by the window that won it: only that socket's `card_report` counts, and with none in `CARD_REPORT_WAIT_MS` the agent is told the change is unconfirmed, never saved. A card names a CLI profile through `profileName`, and the agent sends one only as a `<set:digest>` token. The renderer words a stored value from its own label (`valueWordOf`), never the daemon.
- A tool that waits on a person runs the wait through `context.whileCancellable(…)`.

## Code mode (`execute`)

- With the switch on `code` (the default), `tools/list` offers `execute` and `CODE_MODE_DIRECT_TOOLS`; every other tool is listed only on `classic` (`gatedForToolsMode`, applied once in `createMcpTools`, never per tool).
- Every tool a caller would be listed is a function `geniro.<name>(input)`, read off its own `list`: never rename one without the preamble and the scripts in mind. The index has a hard ceiling (`EXECUTE_INDEX_BUDGET_CHARS`), because the CLI cuts a description past it; its spec fails when a tool or hint no longer fits. A tool words its own line through `indexHint`.
- The sandbox is QuickJS in a worker thread, one fresh worker per script: never give the realm fs, network, process, module loading or a timer but `sleep`, whose caps are `SCRIPT_LIMITS` and which refuses a pause past the hand-back time. A pause whose turn has ended meanwhile (`CodeModeSink.turnOf`) ends its script, or hands it back while a call is out; a sub-agent's script, and one started between turns, goes on. Every function of every namespace is a host function the daemon runs. A script whose await nothing can settle ends at once `unsettled`.
- A tool that returns data answers with JSON, or a note and then its JSON running to the end of the text from the start of a line. Never put text after the JSON. A note-then-JSON answer goes through `this.noteThenJson(…)` (`McpToolResult.noteThenJson`): unmarked, a script reads it as text, since any other answer may end with a line of JSON its author typed. The note goes to `logs` once with its count, whatever came between; a script's own equal lines are joined only in a row (`ScriptLog`), since their place may be what they say.
- Inner rows carry `parentCallId`, never `parentToolUseId` (a sub-agent's child). A script call's own Geniro rows and approval requests carry `payload.scriptCallId`, stamped through `rowOriginOf`; `propose_lessons` stamps nothing.
- A failed script answers `started` (every call it made, each `done`, `failed`, `refused` or `unknown`) and `effects`, read from one record with the rows (TWIN PARSER with the renderer's `callStateOf`), so the agent repeats only what did not take effect. `failed` is only a call the far end refused or one that never went out, and that one is never sent afterwards. Entries equal before their text is cut are one with `times`, and a note several answers opened with stands in the first only. A call that went out and has no word on how it ended (still running, timed out, killed, a dropped connection, a failure inside geniro) is `unknown`. A hand-back lists the calls that already ran and tells the agent not to make them again. Nothing is rolled back.
- A call still running at a hand-back goes on, holds the run in `ScriptWaits`, and its result reaches the agent as a message.

## What a script may do

- A `geniro.*` call is held to the run's own approval rule through `CodeModeSink.decide`. Never add a second policy for it.
- Every other call is a `ScriptCapability` behind its own switch in `codeModeBridges`, decided by ONE pure policy, `decideScriptAction` (`agents/utils/script-action-policy.ts`), in this order: the CLI's own permission rules (deny beats everything, ask raises a card even in `auto`; an unreadable rules file refuses a command, a change or an MCP call, while a read goes ahead without rules); what the mode never allows (a command or change in `plan` or on a read-only run, or where the CLI's own runner holds the mode); the CLI's hooks; then `auto`, a grant from this chat or an allow rule.
- A deny or ask rule reaches every command a line runs (`readCommandLine`): compound lines, substitutions, wrappers, `sh -c`, git past its own options, whatever the letter case. While a deny rule for commands stands, a line running a program its words do not name is refused; code no reading follows (`python3 -c`, a script file, arithmetic, a heredoc) goes on a card too. Beside ask rules for commands it goes on a card while a deny rule of any kind stands (a Claude deny entry Geniro matches nothing against is kept as `other` for this); with no deny rule at all, in every mode but `auto`, and in `auto` only where its text names an ask rule (`textNames`: the rule's words in order, in any language) — user decision: a command hidden in a script file or built from pieces passes there, as it does through the CLI's own shell. A card is also raised for a command a rule could reach once an expansion takes a value (`git push $F` beside a deny of `git push --force`). A line that sets, from an expansion, a variable deciding what a later command runs (`PATH`, `GIT_*`, `NODE_OPTIONS`) counts as code no reading follows. An allow rule or a grant reaches only a single plain command.
- "Allow in this chat" is `ChatGrants` (memory only): a gateway tool or server, changes inside the turn's own folder (never a protected path), commands by one prefix (never a shell, an interpreter or a wrapper). A command grant never reaches the CLI's own Bash.
- A change to a protected path (`protectedPath`: `.git`, `.claude` but its `worktrees`, editor folders, shell startup files) always raises a card outside `auto`.
- `sh`: one-shot under `/bin/zsh -c` (the kill guard reaches zsh, never `/bin/sh`), its process group ended with it; a line that backgrounds work is refused. A program that detached itself is not stopped (user decision). The CLI's PreToolUse hooks run before a command or a change and fail closed; one that rewrites the call refuses it, and a hook's allow takes away no card.
- `fs` reads only the turn's folder and the worktrees of its repository the run's own calls name, never one a script named, judged by real path; beside them, for a path written inside it (`fileRoots`), the scratchpad the CLI's own `init` named (`CodeModeSink.scratchpad`: each conversation's own, gone with its process; claude alone names one), taken only for the session id geniro itself started that process on, inside Claude Code's temporary folder, and while a real folder of this user stands there: a session the CLI opened by itself (a fork, a cleared conversation) has none until a process is started on it. It joins neither `acceptEdits` nor the folder grant, and `sh.run`'s `cwd` does not reach it. A CLI's Read deny refuses the read and hides the file from listings. `rg` and `walkFiles` must list the same set; never pass the caller's glob to ripgrep (it overrides `.gitignore`).
- `fs.edit` / `fs.write` change files only inside the same folders, each decided where it LANDS (`land`: real path, links followed) and refused if that moved by the time it writes. A deny or ask rule and the protected paths are read on the real path AND on the path as the script wrote it, `acceptEdits` and the folder grant on the real path only; a Read deny refuses a change of that file too. Whole or not at all, and changes of one file in one script run one after another (`oneAtATime`), or the second loses the first.
- `mcp.<name>.<tool>()`: a deny or ask rule reaches a call by the registry's name or the one the CLI lists, an allow rule only by the registry's exact name.

## Adding or changing a tool

1. Name it `HOST_<NAME>_TOOL` in `agents/chat.types.ts` if anything outside `v1/mcp` must recognise it.
2. Write the four files and register it in `createMcpTools` (`tools/mcp-tools.ts`), whose order is what a model reads. Dependencies go in `McpToolDeps`.
3. Auto-approval, only when calling it is not itself a decision: an `isHost<Name>Call` predicate in `agents/utils/host-<name>.ts`, because `v1/agents` may not import `v1/mcp`.
4. Renderer: a tool whose call row is hidden goes in `GENIRO_TOOLS` (`chats/geniro-tool.ts`, an unchecked map); a call tool also in `GENIRO_MCP_CALL_TOOLS`.
5. Description audit (`mcp-server.service.spec.ts`): every tool says when to use it, a card tool when not to, and overlapping tools name each other.
6. Name it in `GENIRO_UI_PREAMBLE` by the situation it is for, in the same change (claude lists MCP tools by name only), or exempt it in `PREAMBLE_EXEMPT` with the reason. A tool whose purpose changes, or that is renamed or removed, changes its line too.
7. A refactor meant to change nothing must leave `tools/list` and call results byte-identical; prove it by capturing them before and after.

## The registry gateway

- `McpController` also serves Geniro's registry servers, one route per server (`mcp-registry.md`); nothing of it lives under `tools/`. Both routes answer either protocol era through `utils/mcp-http-exchange.ts`. The endpoint never declares Tasks (user decision 2026-12-12).
- A tool name that would pass 64 characters is listed shortened with a hash suffix and mapped back on the call.