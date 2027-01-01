---
description: The in-app browser in Electron main — tabs, the page's keyboard, operations an agent drives, waits and guards
paths:
  - "apps/ui/src/main/browser/**"
  - "apps/ui/src/shared/browser*"
  - "apps/ui/src/renderer/chats/browser/**"
  - "apps/ui/src/main/window-reload*"
---
# In-app browser tabs

- A tab's `WebContentsView` paints over the renderer, so the renderer swaps it for a still while an overlay is open; for a tooltip it is only held aside, since a view taken off its window loses the page's keyboard.
- What agents may open and drive: `network-constraints.md`, item 8.
- Reload and Force Reload are the app's own (`window-reload.ts`), never Electron's roles, which reload the window and end its terminals.
- Every operation but a wait checks the tab's host before and after each debugger command (`refuseUnread`): Chromium holds a command while a page loads and runs it in the next one. `browser_tabs` lists a tab the chat may not read by its label and host alone.
- A wait reads one document, never "the tab": it checks the host of the main frame's script context and sends each command with that context's `uniqueContextId`, which dies with the document (`page-documents.ts`). A blank window's host is its opener's, a sandboxed page's is its address's, and a page of an unknown host is read, or named with its address and title, only where every host is approved.
- Chromium acknowledges input sent before a page's first paint and drops it, so input waits for `drawn`.
