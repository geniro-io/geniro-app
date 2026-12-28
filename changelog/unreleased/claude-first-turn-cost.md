### Fixed

- The first turn of a new Claude agent on a Haiku model with a large context now records the cost Claude reports, not an estimate several times lower
- One-off requests and plugin steps on a Haiku model with a large context now record the cost Claude reports too
- Quitting Geniro while a Claude agent works, or right after its turn ends, no longer counts that turn's cost again in the agent's next turn
