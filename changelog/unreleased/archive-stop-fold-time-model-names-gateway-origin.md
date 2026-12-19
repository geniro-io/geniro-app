### Improved

- Buttons that start a request (Deliver now, Remove, Pause, Resume, Continue, Close setup) spin in place and keep their size and focus
- Screens that show the same agent's models share one request for them instead of each asking

### Fixed

- A pull request that does not exist on its host reads Not found instead of Status unavailable, and is no longer asked about again in the background
- A code block in a brief no longer ends with a stray backtick, and inline code written with three backticks stays visible
- On a new device's first launch, agents are no longer shown by their command-line name while Geniro loads
- Archiving or deleting a chat stops a command its agent's script is still waiting on at once, instead of up to a minute later or at the command's own timeout
- A team analysis's comparison of many runs comes back within the agent's tool-call time even while one run is still being read, and names the runs it had no time for
- Project and run configuration cards name the model the way the model menu does, instead of its raw id
- **Phone access:** a page served by another computer on your network can no longer reach Geniro through a paired phone's browser
