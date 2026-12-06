### Improved

- New agent sessions reuse more of the prompt cache across chats: on Claude, the memory and knowledge indexes and a board card's instructions now arrive with a session's first message instead of its system prompt, so the team's standing instructions are cached once and read cheaply by every later chat.
