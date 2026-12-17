### Improved

- **Screenshots in questions:** a question card shows a screenshot its agent named only by its path as the picture itself, and agents are told to put screenshots into a question as pictures
- **Repeated steps:** the same call made several times in a row with the same answer, such as a script checking a process until it ends, reads as one step marked ×N; a call whose answer changed or failed keeps its own step
- **Waiting on long commands:** agents answering a call are told to wait on a long command with a monitor, which keeps their call open, instead of checking it in a loop
- **Team leads' task lists:** when a call finishes, the lead is told which of its calls are still running and, until its task list holds them, to put them there with its agent's own task tools

### Fixed

- **Recommendation cards:** an analysis that sent a fractional confidence is told the scale it takes, 1 to 5, and the field's description says so
- **Scripts:** a script sent as `script` instead of `code` runs instead of being refused
- **Team cards:** a long project name in a team card's footer is cut with an ellipsis instead of running past the card's edge
