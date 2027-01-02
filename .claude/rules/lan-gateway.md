---
description: The LAN gateway and the public tunnel — who may reach the Mac, sign-ins, what a paired device may read, routing and the proxy, a server's owner, programs with an access key
paths:
  - "apps/ui/src/main/remote/**"
  - "apps/ui/src/main/ipc-registry*"
  - "apps/ui/src/main/thread-changes*"
  - "apps/ui/src/main/run-folders*"
  - "apps/ui/src/renderer/remote/**"
  - "apps/daemon/src/auth/**"
  - "apps/daemon/src/v1/external-api/**"
  - "packages/client/**"
  - "apps/daemon/src/v1/**/local-file*"
  - "apps/daemon/src/v1/**/remote-*"
  - "apps/daemon/src/v1/**/sensitive-path*"
  - "apps/daemon/src/v1/**/geniro-own-data*"
---
# LAN gateway and public tunnel

## LAN gateway

`main/remote/`, `Settings.remoteAccessEnabled`: the one inbound exception, off by default on a new install (only a settings migration writes it on, into a file older than the key).

- The daemon still binds `127.0.0.1` only; every LAN-facing byte goes through that directory, which reverse-proxies to loopback.
- Nothing reaches the daemon for an unpaired device: pairing gates `/v1/*`, `/health` and the `/ws` upgrade. Each of them, and the gateway's own routes, also checks `Origin` against the request's `Host`.
- One exception (user decision): a GET or HEAD of exactly an artifact page's media (`isArtifactMediaRequest`) passes without the cookie and WITHOUT the launch token, gated by the page's own 256-bit key at the daemon, because the opaque-origin frame sends no `SameSite` cookie. A GET of exactly a plugin page (`/v1/plugin-pages/:id`) passes the same way, gated by its own 256-bit key: a `credentialless` frame sends no cookie at all. The plugin page's HTML holds no data.
- The daemon token never leaves the machine: the gateway injects `Authorization`, strips what the browser sent and rewrites the token in a `/ws` upgrade URL.
- Pairing takes one of two proofs that the person stands at the Mac: the rate-limited code shown there, or the key in the Mac's QR code (user decision), spent by its first use and replaced together with the code.
- The key stands only in the QR code's picture, after the `#` a browser never sends. The page removes it from the address bar before anything reads it. No log, error or answer names it.
- A sign-in works only on the address it was made on, on a public one only while exactly that address is open. Closing a link pauses its sign-ins and does not end them: the same address opened again knows the phone (user decision), and only removing the device ends them. `RemoteGateway.signedIn` is the one check, for the page's session, `/v1`, `/ws`, the bridge and the events alike.
- A device that just paired is never offered, nor joined to, a listed device with more rights than a code gives.
- **Geniro without a window** (a Linux server, `apps/ui/src/server/`) listens on `127.0.0.1` alone, never on the network; the way in is SSH, or a proxy the user runs. Its `Host` list is loopback and the exact names in `GENIRO_SERVER_PROXY_HOSTS`, never a mask.
  - Its pairing code is given to its owner alone: `geniro pair` prints it over SSH, through a socket only the service's own user may open, and an owner's window shows it. A paired device gets no code and cannot revoke an owner's session. `geniro pair --json` makes an owner's device instead of a code: who can sign in as that user already holds everything it guards. Its session is tied to the key sshd let that Mac in by (`server/connect/authorized-keys.ts` tells the command, the Mac does not), or to the machine's id for the user's own SSH, so taking the Mac out ends it.
  - An owner's session is let through where a paired device is refused for being one, never where the request is malformed. It exists on a server only; the Mac's gateway makes none.
- Git reads of a folder a paired device names (user decision): changes, their texts and commits only of the thread's own folders, named with the thread (`ThreadChangesReader.holds`); the branch, the start commit and where the code lives, only of a folder some thread works in (`isThreadFolder`), and of that folder's own branch alone: the repository's other branches and the paths of its other working copies stay on the Mac. Never take a setting, a project or a card for proof that a folder is Geniro's: a paired device writes them. The names of a folder's settings files and the answer about them (`getMachineFiles`, `allowMachineFiles`) are behind the same check. A chat on a server counts by the folder of the Mac it was started from, never by its path there. A server's owner is not limited. Every other channel that takes a folder is `denyRemotely` or `denyGuests`.
- Local files on a paired device (user decision, `LocalFileService`): the viewer's routes may read a file a chat or card link names. One outside the run's or card's folders, a hard link, or one whose name says it holds a secret (`utils/sensitive-path.ts`) answers a question and a one-time token.
  - Geniro's own data folder is refused outright (`utils/geniro-own-data.ts`): `daemon.json`, settings, database, logs and plugins never leave the Mac.
  - Pictures open through the image routes with no question (user decision); one that route refuses is never read as text.
- A paired device may refresh plugins, press their buttons, approve, edit, re-folder and delete them (user decisions), so it can make an approved command run on the Mac. An unapproved plugin's page it gets as a picture. On the Mac alone stay Show in Finder and the saved values (`/v1/plugin-data`).

## Public tunnel

`main/remote/tunnel.ts`: a third-party client the user already has (`cloudflared` first, `ngrok` beside it when needed), pointed at the gateway's loopback side. Geniro hosts nothing and holds no credential for it.

- Tunnel requests meet the same Host guard, pairing gate (above: a sign-in is bound to its address), `Origin` check and injected credential.
- The readiness check runs while starting only, in main's Node, reaching only the user's own tunnel and its zone's nameservers, with no credential. Never ask the system resolver for the new name: an early lookup can leave the address dead on the user's network.
- An address this Mac could not check, whatever the cause, is shown with a warning (`unchecked`) only after several such checks in a row and a wait (user decision).
- With both clients running, the first to answer through the public route is kept and the other is stopped at once (user decision). `ngrok` runs on the user's own ngrok account, shows visitors ngrok's warning page and can put the public IP in the link: the page says so wherever an ngrok link is shown.
- A tunnel is opened only by a press at the Mac (`denyRemotely`). A launch starts with no tunnel.
- Never: a relay or rendezvous host of geniro's own, a credential for one, a tunnel opened unasked, or reaching the daemon other than through loopback.

## Programs with an access key

`main/remote/api-gate.ts`, the daemon's `v1/external-api/`.

- A key opens `/api/v1` and nothing else: seven actions on chats, never the daemon's other routes, `/ws` or the gateway's own. A missing, unknown and revoked key get one 401. The right `read` starts and answers nothing.
- On a Mac it is a loopback listener of its own (`local-api.ts`), there only while a key exists. The LAN gateway and the tunnel answer 404 on `/api`. On a server the gateway, itself on loopback, answers it.
- `GET /health/check` answers there too, without a key: whether the daemon is ready, and nothing else.
- `Host` and `Origin` are checked as on the gateway. The daemon gets the key's id, name and right in `x-geniro-key`, never the key; whatever a client sent under that name is dropped, and no answer carries the daemon's token.
- A program names a saved agent or a CLI and a project, never a folder, a permission mode or a team. It may answer a question without a secret field and allow a CLI's own shell command once. Every other card is the user's, the CLI's own ask to read or change a file included: where a card is put up it names its origin, and a new kind is closed until that is decided (`ANSWER_IN_GENIRO`).
- Revoking a key ends every stream it holds. Keys are made on the Mac or by a server's owner; a paired device lists and revokes them.
- The `geniro` command and `packages/client` reach only the address the user logged in to: `https`, or `http` on loopback, never through a redirect. `--ssh` is the user's own `ssh`, for as long as the command runs (item 13's limits).

## How it is built

- A throw in the `request` or `upgrade` listener stops the gateway for every device, so an address is read only through `requestUrl`. The one unpaired `/v1` arm is `artifact-media-request.ts`, a twin of the daemon's shapes.
- `daemon-proxy.ts` drops any client `x-geniro-via` and stamps `remote` on everything it forwards for a paired device (twin of the daemon's `auth/remote-marker.ts`). On a server an owner's session goes without it, unless the request itself says it is made for a phone of the owner's: the value `remote` only ever lowers rights.
- `pairing.ts` compares the code and the key in constant time. `device-registry.ts` stores only the token hashes of a device's sign-ins (0600) and lets neither out. `remote-devices.json` keeps one row a sign-in in the shape older versions read, and `remote-sign-ins.json` what such a version drops when it writes, so going back to one and forward again loses no phone and no sign-in; keep it that way. A write that fails is a 500, never a throw out of a listener.
- A record let in over SSH (`owner`, on a server) has more rights than a phone: it is never offered as "is this your iPhone?", never joined to or from, and never counted as old.
- Bodies go out through `stream.pipeline`, never `pipe`.
- A tunnel's client is spawned with only `PATH` and `HOME`. Every tunnel address is masked in the log.
