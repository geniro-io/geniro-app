### Fixed

- An agent's script now gets your whole answer to its question, even when the answer ends with a line of JSON
- A script's call in the chat shows its whole answer, not only the JSON at the end of it

### Internal

- The tests that drive git no longer hang or fail inside an agent's shell
- Interrupting a local dev stand while it starts now stops everything it had started
