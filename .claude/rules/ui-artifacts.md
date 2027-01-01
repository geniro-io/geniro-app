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
---
# Artifact pages

- The frame's sandbox, links, folder button and answers follow `network-constraints.md` item 3. The page is served by the daemon, never put in `srcdoc`, loaded with `referrerPolicy="no-referrer"`, and keyed by `${artifactId}:${version}`.
- Everything crosses by `postMessage` filtered on `event.source`. A picture click, an Escape, a folder press and answers count only while the frame holds focus, so a page cannot act on the app unprompted; scroll gestures count either way (`FRAME_GESTURE_EVENT`).
- The platform's Back from inside a page closes the full-screen view; the page's own history steps stay the page's (`ARTIFACT_HISTORY_MARK`). Without a Navigation API a close steps back one entry at a time and never past the entry under the view (`stepBack`). Never trust a count the page posts, never `history.go` past the app's first entry.
- A page's picks wait in one outbox per page (`artifact-answers-outbox.ts`), one save at a time, until the daemon has them; only a pick the daemon refused is dropped, and the page keeps saying so.
- A load that never announced itself is loaded again once, by the host (`reload-frame.ts`): the page's own reload carries no cookie, so a paired device's gateway refuses it.
- A `show_artifact` row is never claimed into a call card (`UNCLAIMABLE_KINDS`).
- A saved file must look like the framed page: `ARTIFACT_FILE_CSP` is a twin of the daemon's `artifact-page.ts`, inserted into a parsed `<head>`, never by text splice.
- Host links open only `http:`, `https:` and `mailto:` (`shared/link-schemes.ts`). Every Save control reads `ArtifactSaver.canSave`; one save at a time.
- Share (`use-artifact-sharing.ts`): the link is read from the daemon each time the panel opens, only for an uploaded share, and never kept in the list. `shares_changed` never reaches a paired device, which re-reads on its own presses. Settings → Sharing checks a place only on Check, never on open.
