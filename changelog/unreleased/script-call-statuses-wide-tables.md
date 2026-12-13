### Fixed

- When a script an agent runs fails, each of its calls now reads the same to the agent and in the thread: failed if it never went out, unknown if it was sent and nothing came back
- A wide table on a page an agent published now scrolls inside its card on a phone instead of running past the edge and getting cut off

### Internal

- Tests no longer depend on how fast or busy the machine is, and the startup tests leave no background process or throwaway profile behind
