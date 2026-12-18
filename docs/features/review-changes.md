# 🔍 Review changes

Press a thread's changes chip to read everything it changed as a GitHub-style diff with line numbers and highlighting. Tick files Viewed, comment on a line, a range or a whole file right in the diff (hover a line, or tap it on a touch screen, for its blue + button at the edge of the line numbers; Shift-click another line to cover a range), and send the comments to the agent as one review; it answers under each one. The changes chip counts the comments with a speech glyph: yellow while some are not sent, green once all are; its tooltip says how many. Comments stay in Geniro, never in git.

## Grouped by pull request

The files are grouped the way GitHub's Files changed groups them: each of the thread's pull requests is a root of the tree on the left, with its files under their folders. Fold a pull request or a folder with a press, the arrow keys or Enter, or use Collapse all and Expand all; the thread remembers what you folded. A pull request whose files you have all marked Viewed folds by itself.

- A pull request checked out in one of the thread's folders is read from that folder, so what is not pushed yet shows too, and you can comment on its lines.
- A pull request no folder holds any more, such as one merged after its worktree was removed, is read from GitHub or GitLab through your own `gh` or `glab`, each pull request on its own, so one slow host never holds up the others. You can comment on its lines, a range or the whole file as on GitHub; the comments stay in Geniro, carry the pull request they were made on, and go to the thread's agent with the review. Nothing is posted to GitHub or GitLab. A comment whose line changed in a later push reads as outdated. When the host cannot answer, the screen says why inside that pull request, on a phone too. An archived thread's changes can be read but not commented on.
- Work in the thread's folders that belongs to none of its pull requests is a root of its own, after them.

Each pull request is one frame on the right: its heading, then its files. As you scroll, the tree marks the file at the top of the screen, or the folded folder that holds it; a file pressed in the tree stays marked until you scroll again. The tree ticks each file you marked Viewed and shows how many comments a file has, in the attention colour while some are not sent; a folder and a pull request add up what is inside them, folded or not. Drag the tree's right edge to widen or narrow it, or focus it and use the arrow keys; a double click puts it back, and the width is remembered.

The changes chip adds up everything the screen shows, and its tooltip splits the figures by pull request. Every thread with a pull request has the chip, an archived one opened from the board, search or the command center included.

The diff is drawn as GitHub's: a changed file has its old and new line numbers side by side, an added file only new ones and a deleted one only old ones, each column as wide as the file's longest number, so a line of a file of tens of thousands of lines keeps one height. The numbers stand on a tinted gutter, green or red on a changed line, with the + or − in a column of its own, and each hunk starts with a blue band whose arrow shows more lines around it. Press anywhere on a pull request's or a file's heading to fold or unfold it. A file's header shows how many comments it has with the same speech glyph as the tree, folded and Viewed too.

In the tree a file's tick and comment count stand before its name, and only on a row that has one, so every other name starts at once. When the tree is narrow a name keeps its start and its extension and gives up its middle, and a file's line figures leave the row first; the whole path is in the row's tooltip. The dot before a file's name is its kind (modified, added, deleted, renamed), named in its tooltip; a file you marked Viewed shows its tick there instead, green for an added file, red for a deleted one and quiet for any other. Collapse all and Expand all are the two icons beside the viewed count.

On a phone the screen shows one file at a time; Files opens the same tree in a sheet from the bottom.
