### Improved

- **Pull requests:** when every check of a pull request has finished, at least one passed and none failed, the agent that opened it gets one message and goes on by itself. It comes once per commit and uses your subscription for that turn; the switch for failed checks and conflicts turns it off too

### Internal

- One copy each of the CLI and MCP sign-in start, the reading of a pull request's files and commits, the text search indexes, the Manager's tools and the error text helper
- Small leftovers of the last cleanup: rules that named the wrong place, a lost test and checks that could not fail
- The specs share their helpers instead of each carrying its own, and four of them no longer fail at random on a busy Mac
