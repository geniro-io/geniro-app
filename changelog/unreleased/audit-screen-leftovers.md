### Improved

- On a narrow phone, a question card's hint fits its line

### Fixed

- Adding an MCP server with `${NAME}` as a value keeps the variable, so it is filled when the server starts instead of being saved as the key itself
- A system analysis started from your phone is no longer cut off after 30 seconds
- Deleting a team with **Forget them** keeps a memory saved while the question was open
- A team builder chat no longer overwrites edits you made while it worked; the page reads Changed elsewhere, with Reload
- **Resume** on a paused queue waits for the agent's turn to end when it is working
- A review waiting for the turn to end is still sent after a reload
- Picks on an agent's page that were not saved yet survive a reload
- A rejected board title or description stays in its field, and unsaved project text and team changes survive a reload
- Tab reaches the links inside a page opened full screen
- Turning an agent's switch on one device no longer undoes a change made on another
- A plugin whose file changed no longer pushes the blocks below it down
