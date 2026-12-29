# 🔒 Local-first, for real

Geniro has **no cloud backend, no account and no telemetry**. Chats, teams and task history live on your Mac. Your agents keep their own logins and talk to their own model providers.

- The daemon listens on loopback only, with a fresh credential every launch.
- Phone access goes through a separate gateway and only works for devices you have paired.
- Secrets live in the macOS Keychain, never in a database or a file. The one exception is the browser's per-chat cookies, which stay in its own store on your Mac, as in Cursor.
- Agent-built pages run in a sandbox.
- [Suggested replies](chats.md) are off until you choose a model for them. The model you choose then gets the words of the thread you are looking at, yours and the agent's, through its CLI and your own login; without commands, their output, files or pictures. With one model for every thread, that includes threads of other agents. Geniro stores no suggestion, only daily counts, on your Mac.
- Geniro's own network calls are few: app updates and the public model price list. CLI installs, the optional Cursor spend lookup, tunnels, sharing, the in-app browser and the pages of your plugins, which reach only the sites you approved, use the network only when you set them up, press for them, or an agent opens a page. A chat goes to its agent vendor's cloud only when you turn [remote work](cloud-agents.md) on and send it there.
