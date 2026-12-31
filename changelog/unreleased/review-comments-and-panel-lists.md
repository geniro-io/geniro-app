### Fixed

- **Review changes:** a half-written comment stays when you widen its range with Shift-click or start another one, and a comment belongs to its pull request, so it no longer shows under the next one checked out in the same folder; the agent is told which one it was made on
- **Review changes:** a comment is no longer called outdated, to you or to the agent, when the host could not be read or when the comment is on a line shown around a change that nobody touched; lines you unfolded follow the agent's edits
- **Review changes:** Open in review goes to the comment on a phone too, in a file marked Viewed and in a pull request read from its host
- **Changes:** one huge generated file no longer hides the diff of every other file, and the changes chip catches up after a short turn
- **Thread panel:** comments, team notes, artifacts and pull request outcomes stay on screen when they cannot be read again, with the reason and Retry, and catch up after a lost connection
- **Commands:** the output window of a command that failed says so instead of "completed", and Stop all works when one of the processes has already ended
- **Notes:** pressing a team note in the chat opens it also when the Notes tab is already open
- **Terminal:** the Terminal button in a thread hides the panel, and brings back the shell already open in the thread's folder instead of starting another; a paired phone or tablet no longer offers a terminal it cannot open
- **Phone:** Back closes a thread's side panel before it closes the thread
- **GitLab:** one server that does not answer no longer asks you to update `glab` for the merge requests of every other server
