### Fixed

- Adding a plugin's server in an agent's MCP window keeps the list where it is: the refresh button no longer spins and "Starting each server…" no longer replaces it, only the row being added shows progress
- After you add a plugin's server with the keyboard, focus stays on its row instead of dropping to the page, and opening or cancelling its form keeps it there too
- A command's output window says the command was stopped, and drops its Stop button, once you stop it; it does the same when the command ends on its own
- A plugin server with a long name no longer pushes the MCP window wider than a phone screen, and the command output window on a phone keeps its state word ("running", "cancelled") whole and shows the detached mark, exit code and start time on a second line
- Stopping a command from its output window by keyboard keeps focus inside the window, and closing it gives focus back to the list that opened it even when the stopped command has left that list
