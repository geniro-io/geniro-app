### Improved

- On a phone, the hint at the foot of a question card is short enough to read whole
- A queued message always says when it will be sent, however long it is; on a phone and in a narrow window the note stands under its words
- On a phone, the header of Review changes takes two lines instead of three

### Fixed

- Adding an MCP server with `${NAME}` as a value keeps the variable, so it is filled when the server starts instead of being saved as the key itself
- A system analysis started from your phone gets three minutes to start, instead of being cut off after 30 seconds
- Deleting a team with **Forget them** keeps a memory saved while the question was open
- A team builder chat no longer overwrites edits you made while it worked; the page reads Changed elsewhere, with Reload
- **Resume** pressed while the agent works no longer sends the next message into its turn; it goes once the turn ends
- Picks on an agent's page that were not saved yet survive a reload, and the notice about them stands under the page instead of over its buttons
- A card title that could not be saved stays in its field and says so, instead of going back to the old name
- What you typed in a card's title and description or in a project's instructions, and changes to a project's team that were refused before you left the page, survive a reload and a quit
- Tab and Shift+Tab reach the links and buttons of a page opened full screen, and a table that scrolls sideways shows when it has the focus
- Turning an agent's switch on one device no longer undoes a change made on another at the same moment
- A plugin whose file changed no longer pushes the blocks below it down
- "daemon unreachable" under **Start analysis** goes away once the connection is back
- An MCP server whose variable is not set says to edit it on your Mac, since a phone cannot
