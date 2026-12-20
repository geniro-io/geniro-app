### Fixed

- Adding a plugin's server in an agent's MCP window keeps the list where it is: the refresh button no longer spins and "Starting each server…" no longer replaces it, only the row being added shows progress
- After you add a plugin's server with the keyboard, focus stays on its row instead of dropping to the page, and opening or cancelling its form keeps it there too
- A command's output window says the command was stopped, and drops its Stop button, once you stop it; it does the same when the command ends on its own, and a "couldn't stop" message from an earlier try goes away with it
- A plugin server with a long name no longer pushes the MCP window wider than a phone screen, and the command output window keeps its state word ("running", "cancelled") and the detached mark whole while the command name gives way; on a phone the name has the first line to itself and the state, detached mark, exit code and start time follow below it, wrapping rather than being cut
- Stopping a command from its output window by keyboard keeps focus inside the window, and closing it gives focus back to the list that opened it, or to the page's content when the stopped command was the last one and the list has gone; in the Terminals list, stopping a command from its row keeps focus on the list's button, or on the page's content once the list has gone
