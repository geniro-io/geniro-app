### Fixed

- **Code mode:** when Claude cannot read your organization's policy for a moment, such as while the network is down, Geniro starts the turn again by itself twice before it reports an error
- That error now says what happened, that your message was not sent and what to do, instead of "Claude run failed (error_during_execution)" under a line about ordinary tools
- A team member that meets it keeps its conversation instead of handing the turn to another pool member, which started a new one
