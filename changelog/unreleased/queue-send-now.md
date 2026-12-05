### Fixed

- **Send now** on a queued message works in the first seconds of a turn, while the agent is still starting up: the message goes out right behind the turn's prompt instead of being refused. When a message still cannot go out, the queued row says why in full on its own line, and its Send now stays inactive until then. On a phone, pressing Send now for an agent that cannot take a message mid-turn now shows the reason on the row.
