### Improved

- Agents see the shape of a few Geniro calls before they make them — closing a goal, the memory title and body limits, a pointer's subject — so fewer calls fail and get repeated
- Agents are told that every Geniro call inside a script is written with the `geniro.` prefix, so a call copied from the function list no longer fails with "not defined"
- An agent answering another agent's call, and the background runs that learn lessons, are no longer told to mark a reply as the answer for you

### Fixed

- Recording how a thread ended no longer fails at the very end when the agent sends an empty artifact
