### Improved

- **Team activity:** each call row shows its own time, context and spend, and the block's header shows the total of every call
- **Team activity:** an opened call uses the card's full width, and its message field looks like the chat's own message box
- **Team activity:** an opened call's latest steps end each finished turn with "Turn done" and its time and cost
- A member's conversation shows its reasoning in the same small muted style as the main chat, and each finished turn ends with "Turn done" and its time and cost
- The thread header shows members' pictures instead of initials, at most a few faces and "+N" for the rest

### Fixed

- On a phone, call and sub-agent rows in Team activity put their figures on a second line instead of drawing them over the name
- Call timers in Team activity no longer jump: the header no longer switches between calls, and a running timer never steps back or shifts its neighbours
- On a phone, the status pill of a pull request row is no longer cut off at the right edge
- On a phone, the "Latest" button sits in the corner instead of covering a call's message field
- Delegated sub-agents are no longer listed twice in an opened call, once as a step and once as their own row
- A member's window opened while its call works now shows the call as finished once it ends
