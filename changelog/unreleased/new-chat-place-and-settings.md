### Fixed

- **New chat:** picking a project starts the chat in that project's folder, and the pill names the folder whenever it is not the project's own
- **New chat:** a saved configuration made on another device appears at once and is no longer erased by an edit here
- **New chat:** going to another thread while a chat is being created no longer pulls you back, and what you type there stays there
- **New chat:** a message whose chat could not be created never turns up in a chat for another project: once you have moved on, the new-chat page says it was not sent, and **Open** brings it back with its project, folder, branch and agent or team
- **New chat:** a message for a team or project deleted since is never handed to another one: Send waits until you choose who and what it is for
- **New chat:** a message waits until the branch has switched, and stays in the box with the reason if it could not
- **New chat:** an effort level the chosen model does not have is no longer sent
- **New chat:** the branch shown is read again when you open a new chat or come back to the window, and belongs to the folder on screen
- **New chat:** on a phone the branch is greyed with "On your Mac", and a branch that could not be switched says why
- **Branch switch:** a slow checkout is no longer cut off after five seconds, leaving files of two branches in your folder
- **Pull latest** and **Bring changes along** always put back your own changes, even when an agent stashes in another worktree meanwhile
- **Pull latest** on a branch with no remote pair says so instead of showing a git command
