### Fixed

- **Agent buttons and cards:** a press made while the agent works is sent when its turn ends even if you open another thread meanwhile, and two buttons of one card pressed while it waits both go out
- **Message queue:** a paused queue you emptied no longer holds back the next message you write
- **Message queue:** a message whose **Send now** the agent could not take goes out by itself once you press **Stop**, instead of staying in the queue
- **Message queue:** a picture too large to keep through a page reload is named on its message, which then waits for you instead of going out without it
- A refused Send now, Stop or new chat no longer takes away the Stop button of another thread you opened meanwhile, or shows its error there
