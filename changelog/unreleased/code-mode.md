### New

- **Code mode:** agents work with Geniro by writing one short script instead of calling its tools one by one

  An agent now gets a single tool that runs a small JavaScript program, and every Geniro tool — the board, cards, memory, calls to teammates, the browser — is a function that program can call. It can read your tasks, pick the right ones and update them in one step, which saves time and tokens. Each call still asks for your approval when it did before, and the chat shows the script with one row per call. It works with claude, codex and cursor, and is on by default; Settings → Agents → **Geniro tools** switches back to the classic tools.
