### Fixed

- Pressing Retry for a message Geniro had already delivered no longer leaves the chat stuck on "Working…" with every later message waiting in the queue: the message just shows as sent
- Pressing Retry for a message while the agent is still working on it no longer puts it into the queue a second time, which left the next message you wrote stuck behind it
