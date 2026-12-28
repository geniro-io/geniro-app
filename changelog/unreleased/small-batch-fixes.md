### Fixed

- **Pull requests:** a link an agent prints in parentheses, or with a plain #fragment, now gets its chip on the thread
- **Schedules:** a Run now card says Not applied, with the reason, when the run could not start, instead of staying at Run requested
- **MCP servers:** a server over SSE that fails to connect is no longer retried in the background for as long as Geniro runs

### Internal

- Three tests that failed on a busy machine or in CI now pass whatever else the machine is doing
- Stopping a local dev stand no longer ends other processes running in the same folder
- The style guard also catches negated ancestor variants, and the daemon's notes on a broken API schema say what really fails
