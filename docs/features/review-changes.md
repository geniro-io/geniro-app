# 🔍 Review changes

Press a thread's changes chip to read everything it changed as a GitHub-style diff with line numbers and highlighting. Tick files Viewed, comment on a line, a range or a whole file right in the diff, and send the comments to the agent as one review; it answers under each one. Until you send them, the changes chip says how many comments are not sent. Comments stay in Geniro, never in git.

## Grouped by pull request

The files are grouped the way GitHub's Files changed groups them: each of the thread's pull requests is a root of the tree on the left, with its files under their folders. Fold a pull request or a folder with a press, the arrow keys or Enter, or use Collapse all and Expand all; the thread remembers what you folded. A pull request whose files you have all marked Viewed folds by itself.

- A pull request checked out in one of the thread's folders is read from that folder, so what is not pushed yet shows too, and you can comment on its lines.
- A pull request no folder holds any more, such as one merged after its worktree was removed, is read from GitHub or GitLab through your own `gh` or `glab`. That part is read-only, so comment there on the host. When the host cannot answer, the screen says why under that pull request.
- Work in the thread's folders that belongs to none of its pull requests is a root of its own, after them.

The changes chip adds up everything the screen shows, and its tooltip splits the figures by pull request. Every thread with a pull request has the chip, an archived one opened from the board, search or the command center included.

On a phone the screen shows one file at a time; Files opens the same tree in a sheet from the bottom.
