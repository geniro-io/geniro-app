### Improved

- Agents are named Claude, Codex, Grok and Cursor everywhere a name stands among words — the chat list, the composer, calls, teams, tasks, the command center and Settings — instead of a lowercase id such as `cursor-agent`
- Every Settings group that explained itself in a tooltip on its title now has a "?" after the title, which opens on a press, a tap or keyboard focus, so the explanation is reachable on a phone

### Fixed

- The "?" that explains a setting is easier to press on a phone: its tap area is now 40 px tall and reaches a little past the "?" on both sides, with the "?" and the line around it unchanged
- A fallback agent that uses the default model and profile no longer shows a cut-off "default mo…" on a narrow screen
- An instruction added for one team member in a project is saved only once it has text, so an empty one no longer counts as a change to the team
- A team member's sheet shows "Loading models…" instead of the model's raw id while the CLI's model list loads
