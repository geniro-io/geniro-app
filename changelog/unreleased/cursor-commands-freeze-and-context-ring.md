### Improved

- **Agents panel:** each working agent shows the tool it called last under its messages, instead of "No messages yet" while it works without writing
- **Context ring:** it turns yellow from 70% and red from 90%, wherever an agent's context is shown
- **Team activity:** a call's time stands at the right edge of its row and stays there when its context and cost appear

### Fixed

- Geniro no longer stops answering for many seconds while a Cursor agent runs a long series of commands, which left a call's latest steps, its context and its plan limits loading
- The context window's details say when they could not be loaded and offer Retry, instead of going back to loading
