### Fixed

- Codex token and cost figures no longer count an earlier request a second time after a conversation is reopened, when it is compacted while open, or when a message is refused at the usage limit
- Stopping a Codex turn keeps the tokens of the requests it had already made, and a turn that asked the model nothing no longer counts as a turn in statistics
- Stopping an agent that was waiting for its sub-agents keeps what its finished answer had already spent
