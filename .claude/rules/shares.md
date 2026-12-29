---
description: Encrypted share links — destinations, sign-in waits, revoke and auto-revoke
paths:
  - 'apps/daemon/src/v1/shares/**'
---

# Shares

`v1/shares`: encrypted share links for artifacts. What may leave the Mac and what a paired device may do: `network-constraints.md` item 6; `shares.controller.spec.ts` pins the routes a paired device reaches.

- The config is pushed by Electron main (`PUT /v1/shares/config`) and held in memory only; until the first push nothing is shared.
- A share encrypts the newest stored version's saved-file document (no audio or video) with a fresh IV per upload (`share-envelope.ts`) and uploads only the envelope, from a 0600 temp file.
- One share per (run, artifact): sharing again re-uploads to the same object under the same key, so the link handed out keeps working. Operations on one page are serialized.
- Keys: `ShareKeychain` writes through `security -i` on stdin (never argv), reads back to confirm, and `registerSecret`s every key it mints or reads.
- Destination CLIs run through `runManagedCommand`: argv only, ProcessRegistry, child journal, group kill at the deadline. Custom command tokens refuse shell characters and a shell program, on both sides of the settings twin.

## Signed out

- Before every upload the sign-in profile's credential check runs with stdout DISCARDED (`discardStdout`: `gcloud auth print-access-token` prints a live token). A failure is a sign-in problem only by the profile's patterns, never a spawn error, a timeout or a network failure.
- Such a share waits as `awaiting-sign-in` with its key minted. A first upload waits with `sharedVersion` 0 (the column stays NOT NULL, since a nullability change rebuilds the table), a page shared before with the version already uploaded. After the user's press and a passed re-check it is retried once.
- Every outcome wakes the agents that asked, never with a link while agents may not share, asked again as each wake leaves: turning the switch off withdraws every link not yet sent, also from a wake waiting for its turn (a note already owed is not recalled).
- A waiting share that was never uploaded is dropped with its key when its run goes, or when the agents' switch is off (on any settings push, and again at the retry) and an agent asked for it; when its place was removed it ends `failed` with its asker told. In each of these cases a waiting share that holds an older upload goes back to `live`: its page is still public, and the row and key are the only way to revoke it.
- A wake lost to a restart is sent again by the boot sweep, only after the first settings push and only to askers whose wake never settled (`asker`, `agentToldAt`).
- Accepted limits (user decision): an owed note is in memory, so a quit loses it; each link reaches the agent at most once.
- `shares_changed` carries no link and goes only to the Mac's own sockets (the `desktop` room).

## Revoke

- Remote delete first, then the key, then the row. A failed remote delete keeps both and marks `revoke-failed`. An object already gone counts as revoked only where the CLI says so plainly; a custom command is judged by its exit status, and a timeout never counts.
- Run teardown and the archive sweep never run the remote delete.
- Revoke all takes the ids the user saw listed, never "everything now". It and the auto-revoke sweep go one page at a time, carry on past a failure and report it. The sweep judges by `createdAt` (the first share), re-asks the setting before each page, and never runs on a config push, so changing the setting revokes nothing in the same gesture.
