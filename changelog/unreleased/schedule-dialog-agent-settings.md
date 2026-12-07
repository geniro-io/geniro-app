### Improved

- **Schedules:** the schedule dialog picks the model, effort, context window, model settings and profile a run uses, with the same model chip as a new chat, and its approval with the same picker as everywhere else
- **Schedules:** the run time and a one-off's date are picked from Geniro's own hour and minute lists and month calendar instead of the system popups
- **Teams:** a member's settings, each agent pool member and a saved run configuration pick the model, effort, context window, model settings, auto-compact and profile through the same model chip as a new chat; a team member keeps **Custom…** for a model id the CLI does not list
- **Dates:** a card's due date, the chats list's custom activity range and a date or time an agent asks for on a card are picked from Geniro's own calendar and hour and minute lists instead of the system popups
- **Board:** a card's approval can go back to "project default", and a project's to "cli default"
- **Board:** a card's "Runs as" caption says "partly from the project" when the card names the project's own agent or sets some of its settings itself
- **Board:** a card's and a project's run settings pick the model, effort, context window (project), model settings and profile through the same model chip as a new chat; a card that inherits shows the project's values and offers "project default"

### Internal

- Agent rules name the one shared picker for an agent's run settings, and the shared time and date fields
