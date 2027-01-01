---
description: The claude CLI adapter — first-prompt MCP gate, refused starts, questions, mid-turn answers, plugins that answer for the user
paths:
  - "apps/daemon/src/v1/agents/adapters/claude/**"
---
# The claude adapter

- `reload_skills` is sent only by the command-list probe, never on a live chat.
- A turn the CLI refused to start ends, after the retries, in an error with Retry, and is never started without Code Mode, which the CLI makes permanent (user decision).
- Every claude driver path wires both halves of `ClaudeQuestionLeadIn` / `withNotice`.
- **The answer to a mid-turn message** (`ClaudeMidTurnAnswer`): words before a tool call can come back as a "progress update", a summary in a `thinking` block. Such a summary is told from an answer by the API's facts alone, never by its language or wording. Every claude driver path wires `ClaudeMidTurnAnswer`.
- **Plugins that answer for the user** (`CLAUDE_ANSWERING_PLUGINS`): their `PermissionRequest` hook races Geniro's card and the first answer wins, so every claude turn runs with them off (`enabledPlugins` in `--settings`), never through the user's files.
  - The list names plugins; never recognise one by what its hooks look like: a long time-out does not tell an app's window from a hook meant to deny. Add one only after reading that it brings nothing else a user relies on.
- Lapsed-account markers are evidence-gated (`[]` until observed).
