---
description: Artifact pages in the renderer — the frame, answers, Back, saving, sharing
paths:
  - "apps/ui/src/renderer/chats/artifact-*"
  - "apps/ui/src/renderer/chats/published-artifact*"
  - "apps/ui/src/renderer/chats/use-artifact-sharing*"
  - "apps/ui/src/renderer/chats/use-run-artifacts*"
  - "apps/ui/src/renderer/chats/use-frame*"
  - "apps/ui/src/renderer/chats/framed-page-end*"
  - "apps/ui/src/renderer/chats/reload-frame*"
  - "apps/ui/src/shared/link-schemes*"
---
# Artifact pages

- The frame's sandbox, links, folder button and answers follow `network-constraints.md` item 3.
- Everything crosses by `postMessage` filtered on `event.source`. A picture click, an Escape, a folder press and answers count only while the frame holds focus, so a page cannot act on the app unprompted.
- Host links open only `http:`, `https:` and `mailto:` (`shared/link-schemes.ts`).
- `shares_changed` never reaches a paired device, which re-reads on its own presses.
