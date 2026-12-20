### Fixed

- On a phone, up to three presses of the system Back no longer leave a thread or a settings page while a dialog there is still saving, so the dialog stays open; a fourth press leaves the page as before, and a dialog opened again then can send the action a second time
- On a phone, the first Back after picking an option in a bottom sheet (such as a schedule's project or a thread's actions) now goes back instead of doing nothing, also once a page the pick opened is closed
- On a phone, leaving a thread with Back while its "Archive this chat?" question is open now takes the question away, so the chat you left is not archived by mistake
- Confirmations, plugin and MCP server reviews, MCP sign-in, plugin folders and the schedule editor show their close button as unavailable while they save

### Internal

- The overlay rules now describe how the system Back behaves while a dialog is saving
