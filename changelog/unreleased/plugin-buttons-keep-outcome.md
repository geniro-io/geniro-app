### Improved

- **Plugins:** a button that asks first now also shows the values its command takes from the block

### Fixed

- **Plugins:** a button that runs longer than 30 seconds no longer looks failed on a phone while its command goes on
- **Plugins:** a block shows whether a button is still running and how its last run ended, also after you leave the thread or close the panel
- **Plugins:** a confirmed button acts only on the data you saw when you pressed it
- **Plugins:** a button repeated in every row of a list is refused with a reason, instead of always acting on the same row
- **Plugins:** text typed into a plugin's file stays when the panel closes, the plugin goes away or the daemon restarts
- **Plugins:** an approved change shows the new command's data at once, not the old data in the new layout
- **Plugins:** a refused Approve says why, and a block whose file was edited by hand offers Review
- **Plugins:** a plugin made in a card's worktree shows in the project's other chats too
