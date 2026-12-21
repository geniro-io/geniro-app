### Fixed

- When an agent sends a pull request together with how the thread ended, the refusal now lists the pull request fields and says to record the pull request in a second call, so both get recorded

### Internal

- A local stand runs under a home folder of its own, so its agents and Settings → MCP servers show only the stand's MCP servers, never the Mac's own
- Two flaky specs, the Projects gallery in the app shell and concurrent calls in the script sandbox, wait on the page and on the calls instead of a clock
