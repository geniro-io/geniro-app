### New

- **Chats:** **Trust this folder** lets a Cursor agent work in a folder of yours that Cursor refused

  When Cursor does not trust your project's folder, press the button beside the message. Geniro starts the refused message or agent call again and tells Cursor to trust that one folder, and nothing else. Cursor remembers your choice, so it does not ask again there. Without the press nothing is trusted, and the line under the button says how to undo it later.

### Fixed

- Cursor agents start again in the folders Geniro makes for tasks and calls: the Cursor CLI released on December 14 began refusing any folder it was not told to trust
- The list of Cursor models no longer comes back empty with that Cursor version
- When Cursor does not trust one of your own folders, the chat says so in plain words, with the command that allows it
- A failed agent call says why it failed in plain words — in the script that made it, on its row under Team activity and in its whole conversation — with the technical text behind **Details**
