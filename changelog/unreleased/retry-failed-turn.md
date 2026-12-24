### Fixed

- **Chats:** Retry on a failed turn runs that turn again, even from an older error, instead of repeating a later request that already worked
- **Cards:** Retry after a card with a password field asks you to type the value again, instead of sending the hidden mask to the agent
