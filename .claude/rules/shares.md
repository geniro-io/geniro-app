---
description: Encrypted share links — destinations, sign-in waits, revoke and auto-revoke
paths:
  - "apps/daemon/src/v1/shares/**"
  - "apps/daemon/src/v1/agents/utils/managed-command*"
---
# Shares

What may leave the Mac and what a paired device may do: `network-constraints.md` item 6.

- The shared document holds no audio or video, and only its encrypted envelope is uploaded, from a 0600 temp file.
- Destination CLIs run through `runManagedCommand`, argv only. Custom command tokens refuse shell characters and a shell program on both sides of the settings twin.

## Signed out

- A first upload waits with `sharedVersion` 0: the column stays NOT NULL, since a nullability change rebuilds the table.
- A waiting share that holds an older upload is never dropped but goes back to `live`: its page is still public, and the row and key are the only way to revoke it.
- Accepted limits (user decision): a note owed to an agent is in memory, so a quit loses it; each link reaches the agent at most once.
- `shares_changed` carries no link and goes only to the Mac's own sockets (the `desktop` room).

## Revoke

- Run teardown and the archive sweep never run the remote delete.
- Revoke all takes the ids the user saw listed, never "everything now". The auto-revoke sweep never runs on a config push, so changing the setting revokes nothing in the same gesture.
