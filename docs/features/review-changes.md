# 🔍 Review changes

Press a thread's changes chip to read everything it changed as a GitHub-style diff with line numbers and highlighting. Tick files Viewed, comment on a line, a range or a whole file right in the diff, and send the comments to the agent as one review; it answers under each one. Until you send them, the changes chip says how many comments are not sent. Comments stay in Geniro, never in git.

When a thread's folder has nothing to show, because its worktree was removed after the merge or the folder never held a commit to compare against, the chip stands for the thread's pull requests instead: their file and line figures, and on press their files and diffs read from GitHub or GitLab through your own `gh` or `glab`. That view is read-only, so comment there on the host. When the host cannot answer, the chip and the screen say why.
