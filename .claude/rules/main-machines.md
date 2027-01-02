---
description: Other Geniros of the user's, reached over SSH — adding and removing one, its identity, the tunnel, its window, updates
paths:
  - "apps/ui/src/main/machines/**"
  - "apps/daemon/src/v1/machine-keys/**"
  - "apps/ui/src/renderer/settings/machines*"
  - "apps/ui/src/renderer/settings/add-machine-dialog*"
---
# Machines

`main/machines/`: other Geniros of the user's, each reached over SSH (`network-constraints.md`, item 13). Chats of this Mac that run there, and the code that goes with them (`main/machine-code/`): `machine-chats.md`.

- A kind of machine is one `MachineProvider` (add, wayTo, remove) in a folder of its own and one line of `machine-providers.ts`. Nothing outside that folder knows how the machine is reached (`machine-boundaries.spec.ts`): the life of a connection (`MachineConnection`) sees a `MachineWay` alone.
- `own-server/` has two ways in: a line of `geniro connect` and an address of the user's. A key of ours never enters main: the daemon puts it into an `ssh-agent` of its own for the start of one connection (`ssh-entry.ts`), and lends that to main alone. A key made for an add that then failed is deleted.
- An add is saved only once the whole way was taken: signed in, tunnel up, the Geniro there named. When the answer to a line is lost, the next connection asks the server which key it let in (`own-server.provider.ts` → `unheard`), so no key stays there unknown.
- Remove answers what it could not do there (`RemovedMachine`), with the exact command: "removed" and "removed from this Mac only" are never one result.
- Adding the server that is in the list already changes how it is entered and keeps its name and chats; the key before is taken back there and here.
- A machine is known by the `geniroId` it answered with when it was added, never by its address: SSH vouches for the machine, not for the Geniro behind the port. It is compared before a session is asked for and on every check.
- One tunnel per machine, a child of this app whose far side reads our stdin, so it ends with the app however that ends. `ssh` opens no port of this Mac: it listens on a socket in a 0700 folder.
- The window's port is the app's own (`machine-relay.ts`), the same every time, because the page's stored data belongs to an origin. Every connection asks who is at the other end before a byte of the window's goes there, and without a tunnel a page gets a waiting note and anything else is cut. So a session never reaches whatever took a port over. The other gateway holds its end: a connection it told of one launch of the daemon is cut, not carried on, once another runs (`toldOf` in `remote/gateway.ts`).
- `SSH_LIMITS` turns off what the user's ssh config shares by itself: agent, screen, ticket, forwarded ports. For an address of theirs the key and the route stay theirs too; with a key of ours their config is not read at all.
- A terminal of a machine is this Mac's `ssh` in a pty of ours, or in the user's own Terminal (`MachineWay.terminal`): it has a connection of its own, reads the key once and shares nothing with the tunnel. The service gives every line of ours in `authorized_keys` the rights of its version as it starts (`renewMacs`), so an older line learns a new right by an update alone.
- Another port of a machine's `localhost` is one more forwarding of its tunnel (`Tunnel.dial`), a socket in the same 0700 folder, made with the first connection to it. Only the browser of a chat there asks for one.
- Removing a machine aborts what is still under way (`Live.work`): every step checks the signal after its wait, before it saves, stores or opens anything, and a session it was about to store is forgotten with the machine.
- What a machine answers goes through `machine-answers.ts`; no word of it becomes part of a command.
- Main tells and asks its own windows alone, through `ownWindows()` (`own-windows.ts`), never `BrowserWindow.getAllWindows()`.
- Each window has a partition of its own, no preload and no way to open a window but through the shared guards: it is a page of another computer, never this app's renderer.
- A session is an owner's device of that server, made over SSH when there is none that still counts. The window's is the cookie of the machine's own partition (`persist:machine-<id>`), cleared when the machine is removed; the daemon gets it in memory, for the chats that run there, and only while a machine answers.
- Only a protocol outside what this app speaks makes a machine `needs-update`; a different version opens.
- A machine behind this app is asked to update (`machine-update.ts`): by the machine's own word it comes in, waits for an agent at work, failed once, or is off. The Mac keeps none of it, so nothing is asked of a machine twice that it already refused.
