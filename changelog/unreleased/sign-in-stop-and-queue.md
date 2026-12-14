### Improved

- **Agents:** **Update** stands on an agent's row only when a newer version is known; an agent that can't be asked says why and offers **Check for updates** instead
- **Sign-in:** while a sign-in waits for a code, a line under the field says where to get one, and a failed one shows its real reason instead of "If the browser didn't open, visit"
- A slow macOS Keychain no longer adds ten seconds per MCP server to the start of every turn

### Fixed

- **Stop** now stops a turn that is still starting, or still moving to a backup account, instead of letting the agent run on
- A message you write after **Stop** goes out by itself once the turn has ended, and queued messages wait for a working sign-in instead of failing one after another
- On a phone, a sign-in's **Cancel** stays on screen instead of being cut off by the card's edge
- When macOS doesn't give an agent its saved sign-in, Geniro says so and what helps, instead of calling the account signed out and asking you to sign in again
