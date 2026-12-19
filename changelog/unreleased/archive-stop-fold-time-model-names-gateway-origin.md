### Improved

- Buttons that start a request (Deliver now, Remove, Pause, Resume, Continue, Close setup) spin in place and keep their size and focus
- The project page asks for an agent's models once instead of twice

### Fixed

- A pull request that does not exist on its host reads Not found instead of Status unavailable
- A code block in a brief no longer ends with a stray backtick
- On a new device's first launch, agents are no longer shown by their command-line name while Geniro loads
- Archiving or deleting a chat stops a command its agent's script is still waiting on at once, instead of up to a minute later or at the command's own timeout
- A team analysis's comparison of many runs answers within the agent's tool-call time, and names the runs it had no time to read instead of answering too late
- Project and run configuration cards name the model the way the model menu does, instead of its raw id
- **Phone access:** a page served by another computer on your network can no longer reach Geniro through a paired phone's browser
