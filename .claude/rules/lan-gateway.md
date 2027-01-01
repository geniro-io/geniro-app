---
description: The LAN gateway and the public tunnel — who may reach the Mac, sign-ins, what a paired device may read, routing and the proxy
paths:
  - "apps/ui/src/main/remote/**"
  - "apps/ui/src/main/ipc-registry*"
  - "apps/ui/src/main/thread-changes*"
  - "apps/ui/src/main/run-folders*"
  - "apps/ui/src/renderer/remote/**"
  - "apps/daemon/src/auth/**"
  - "apps/daemon/src/v1/**/local-file*"
  - "apps/daemon/src/v1/**/remote-*"
  - "apps/daemon/src/v1/**/sensitive-path*"
  - "apps/daemon/src/v1/**/geniro-own-data*"
---
# LAN gateway and public tunnel

## LAN gateway

`main/remote/`, `Settings.remoteAccessEnabled`: the one inbound exception, off by default on a new install (only a settings migration writes it on, into a file older than the key). Mechanics: _How it is built_ below.

- The daemon still binds `127.0.0.1` only; every LAN-facing byte goes through that directory, which reverse-proxies to loopback.
- Nothing reaches the daemon for an unpaired device: pairing gates `/v1/*`, `/health` and the `/ws` upgrade. Each of them, and the gateway's own routes, also checks `Origin` against the request's `Host`.
- One exception (user decision): a GET or HEAD of exactly an artifact page's media (`isArtifactMediaRequest`) passes without the cookie and WITHOUT the launch token, gated by the page's own 256-bit key at the daemon, because the opaque-origin frame sends no `SameSite` cookie. A GET of exactly a plugin page (`/v1/plugin-pages/:id`) passes the same way, gated by its own 256-bit key: a `credentialless` frame sends no cookie at all. It answers the page's HTML, which holds no data.
- The daemon token never leaves the machine: the gateway injects `Authorization`, strips what the browser sent and rewrites the token in a `/ws` upgrade URL. Reading the daemon handle is `denyRemotely`; the status read has the token blanked.
- Pairing takes one of two proofs that the person stands at the Mac. The 6-digit code shown there: rate-limited per address and globally, the global limit rotates it. Or the key in the Mac's QR code (user decision): 128 bits, spent by its first use and replaced together with the code, so it lives 10 minutes at most. A wrong key counts as no attempt.
- The key stands only in the QR code's picture, after the `#` a browser never sends. The address on screen and what Copy takes never hold it; the page removes it from the address bar before anything reads it; no log, error or answer names it; a paired device is sent neither it nor the code. An address found on the internet therefore still needs the code.
- A sign-in works only on the address it was made on. On a public one, only while exactly that address is open: the tunnel's mask admits a page of the provider's zone, never a sign-in on it. Closing a link pauses its sign-ins and does not end them: the same address opened again knows the phone (user decision), and only removing the device ends them. `RemoteGateway.signedIn` is the one check, for the page's session, `/v1`, `/ws`, the bridge and the events alike. A sign-in older than this rule is bound to the first home address it is used on.
- A device that just paired may say it is one of up to three listed ones of its kind, once and within 5 minutes; that sign-in alone then moves to that row. A question left open hides no row: the same phone may come by the next link before it answers. A browser cannot be recognised across links by itself: every tunnel name is a site of its own (Public Suffix List). Never offer or join a device with more rights than a code gives.
- A `Host` geniro would not hand out is refused (only loopback, private IPv4, link-local/unique-local IPv6, `*.local`).
- Git reads of a folder a paired device names (user decision): changes, their texts and commits only of the thread's own folders, named with the thread (`ThreadChangesReader.holds`); the branch, the start commit and where the code lives (`readProjectCode`), asked before a thread is named, only of a folder some thread works in (`isThreadFolder`), and of that folder's own branch alone (`gitInfoForRemote`): the repository's other branches and the paths of its other working copies stay on the Mac. Never take a setting, a project or a card for proof that a folder is Geniro's: a paired device writes them. Every other channel that takes a folder is `denyRemotely`. It keeps a folder nobody opened in Geniro from being read; it is no control against the paired device, which may start a thread in any folder.
- Local files on a paired device (user decision, `LocalFileService`): the viewer's routes may read a file a chat or card link names. One outside the run's or card's folders, a hard link, or one whose name says it holds a secret (`utils/sensitive-path.ts`) answers a question and a one-time token; only a read carrying that token reads it, for that scope and that very file (device and inode), within ten minutes. This guards the user from an unasked secret, on the Mac too; it is no control against the paired device.
  - Geniro's own data folder is refused outright (`utils/geniro-own-data.ts`): `daemon.json`, settings, database, logs and plugins never leave the Mac. Files it keeps for chats and cards, `worktrees/`, `practice/` and a work folder the thread runs in are read like any other file.
  - Judged as written, on the real path and by the folder it opens (device and inode): macOS opens one folder under names the real path keeps apart. Text only, at most 2 MB (or the first 256 KB on request), never binary. Pictures open through the image routes with no question (user decision); one that route refuses is never read as text.
- A paired device may refresh plugins, press their buttons, approve, edit, re-folder and delete them (user decisions), so it can make an approved command run on the Mac. It draws an approved plugin's page itself and reaches that page's sites itself (`network-constraints.md`, item 11); an unapproved one it gets as a picture. Only Show file in Finder stays on the Mac.

## Public tunnel

`main/remote/tunnel.ts`: a third-party client the user already has (`cloudflared` first, `ngrok` beside it when needed), pointed at the gateway's loopback side. geniro hosts nothing and holds no credential for it.

- Tunnel requests meet the same Host guard, pairing gate (above: a sign-in is bound to its address), `Origin` check and injected credential.
- The Host widening is a `*.suffix` mask that exists only while the tunnel is open, and the exact printed host only while it is checked. Never admit a bare `*` or a one-label suffix, and match only at a label boundary (`evilngrok-free.app` is not under `*.ngrok-free.app`).
- The readiness check runs while starting only, in main's Node, reaching only the user's own tunnel and its zone's nameservers, with no credential. Never ask the system resolver for the new name: an early lookup can leave the address dead on the user's network. Once per start the nameservers are first asked for a name outside every zone: where a resolver on the way answers it (port 53 intercepted), the new name is never asked and this Mac cannot check.
- The address is shown with a warning (`unchecked`) only once several checks in a row (`TUNNEL_UNCHECKED_MIN_RESULTS`) could not be run on this Mac and about 30 s have passed since the address came (user decision), whatever the cause: port 53 intercepted, the zone's nameservers out of reach, or no connection to the address. A check that ran and found no answer yet starts both counts again, so a short outage never shows an address known to be unpublished.
- A connected client whose name its provider has not published yet is kept for up to `TUNNEL_PUBLISH_WAIT_MS`, never restarted: a new tunnel gets a new name and starts that wait over. The page says who is slow and for how long.
- `ngrok` is started when `cloudflared` is not installed, fails, or has no address that answers `TUNNEL_BACKUP_AFTER_MS` after the press, printed or not; the first to answer through the public route is kept and the other is stopped at once (user decision). A printed address alone never wins, and a failed check of one provider says nothing about the other: `ngrok` is tried then too, and an address is shown `unchecked` only when this Mac can check no client's address that is still running. It runs on the user's own ngrok account, shows visitors ngrok's warning page and can put the public IP in the link: the page says so wherever an ngrok link is shown.
- Opened only by a press at the Mac (`denyRemotely`). A launch starts with no tunnel; turning remote access off closes it.
- A paired device that turns remote access off is answered first; the tunnel and the listener close after it (`main/remote/after-answer.ts`), so the device shows off only on the Mac's word.
- Never: a relay or rendezvous host of geniro's own, a credential for one, a tunnel opened unasked, or reaching the daemon other than through loopback.

## How it is built

- Routing order: its own routes, `/v1/*` and `/health` proxied, `/ws` upgraded, then the bundle, all behind one path-traversal guard. A throw in the `request` or `upgrade` listener stops the gateway for every device, so an address is read only through `requestUrl`. The one unpaired `/v1` arm is `artifact-media-request.ts`, a twin of the daemon's shapes.
- Match the upgrade as `/ws` or `/ws/…`: engine.io requests the trailing slash, so an exact match breaks live streaming while every unit test passes.
- `daemon-proxy.ts` drops any client `x-geniro-via` and stamps `remote` on everything it forwards (twin of the daemon's `auth/remote-marker.ts`).
- `pairing.ts` holds the code and the QR code's key, minted and spent together, and compares in constant time; `device-registry.ts` holds a device's sign-ins, one per address, stores only their token hashes (0600) and lets neither out. `remote-devices.json` keeps one row a sign-in in the shape older versions read, and `remote-sign-ins.json` the device and address such a version drops from a row when it writes, so going back to one and forward again loses no phone and no sign-in; keep it that way. The list alone decides who is paired. The sign-ins on public links are capped, those at home never. A write that fails is a 500, never a throw out of a listener. Joining a device to another ends what it holds open first, since sockets are filed by device. Revoking a device, or stopping the gateway, destroys its upgraded sockets and event streams.
- `remote-routes.ts` answers through the same `ipc-registry.ts` table as IPC. `on*` channels are no-ops remotely except `onSettingsChanged` and `onDaemonStarting`, the latter heard on the gateway's event stream.
- The page is `no-store`, `/assets/*` are immutable. `serveStatic` answers a missing file 404; only a navigation falls back to `index.html`. Bodies go out through `stream.pipeline`, never `pipe`.
- Tunnel: the client is spawned with only `PATH` and `HOME`; the Host mask is derived from the URL it printed. An address is `open` only once `tunnel-public-probe.ts` saw it answer, or shown `unchecked` with a warning; every client started for one press shares a `TunnelStart`, and only a client still in `clients` may change the state. An expired tunnel ends as `error` and its client is ended with it, judged on the wall clock with two agreeing readings. Every address is masked in the log.
