### Fixed

- Autopilot no longer starts another card while one of its cards waits on your answer or decision or still runs work in the background; that card keeps its slot until it reaches In review, Done or Failed, and a card moved to one of those columns gives its slot back at once
- A call's Done card reads Working again, and the agents list shows the agent, while it carries on after its call returned
- The Agents chip above a team thread's message box keeps spinning whenever the thread reads as working: while the lead works, an agent carries on after its call returned, or a command or monitor it left is still running
- One bad tool call from a script no longer marks a Geniro MCP server as not working for the turn
- A team thread's tasks counter says it counts every agent's list, not only the lead's
