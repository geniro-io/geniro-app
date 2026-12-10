# 🔌 Plugins

Ask an agent for a block that shows something from your Mac, such as "last prod deploys". The agent proposes a plugin: a shell command and how its result is laid out. Its card shows the exact command, and nothing is saved until you press Approve. After that the block sits in the Plugins tab of the right panel of every chat in the folders you gave it; the tab shows how many blocks there are and marks one that waits for review.

- **Only what you approved runs.** The command runs as the exact text you approved. If the plugin's text changes, its block stops running until you review and approve the new version.
- **Fresh when you look.** The block refreshes when you open it, when you press ↻, and on its own timer (every 5 minutes by default) while the chat's right panel is open, whichever tab it shows. Its last result is kept only until Geniro restarts.
- **Edit file.** The block's ⋯ menu and Settings → Plugins open the plugin's file in an editor. A file that does not read as a plugin, or that changed on disk while it was open, is not saved. Saving never approves: the plugin stops running until you review the change, and Geniro opens that review for you.
- **Buttons run commands.** A block can carry buttons, such as one that re-runs a check. A button marked to ask first opens a confirmation with its command line; the others run at once.
- **Settings → Plugins** switches a plugin off, changes the folders it shows in or deletes it. A plugin whose file changed since you approved it shows **Review…**: the approved text against the current one, with **Approve** — the same review its chat block offers.
