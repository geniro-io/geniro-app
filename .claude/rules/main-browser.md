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
- Off every window Chromium draws a page only until the page is hidden once, and one screenshot is enough for that; no focus emulation, resize or capture brings its frames back. So a page an operation works in unseen stands in a window that is never shown (`BrowserService.park`), and the emulation that tells it it is in view ends with the operation.
- A page held at a width (`page-width.ts`) is scaled into its view, and CDP input is placed in the view: a point of the page is multiplied by the scale. With touch emulated a CDP mouse press is a long press, so a phone's page is tapped by touch events. An operation that changes the metrics puts the held ones back.
- Picking an element (`element-picker.ts`) draws with Chromium's own inspector, but every press is stopped in main (`before-mouse-event`): the inspector hands the page a press that no move came before. The element is looked up under the point, through the frames of other sites. Picking outlives whatever an agent does in the tab: its press or picture goes through `ElementPicker.letAgent`, which takes the inspector off the page and lets past main only a press that carries its mark.
- A picked element's name is put together in the page (`READ_ELEMENT`), never taken from the accessibility tree, whose names hold the values of the fields inside. Its words pass `withoutSecrets`; a name that reads as a key never enters the selector.
- Never let `Page.captureScreenshot` cut a page the user goes on using (`clip`): the clicks for a frame of another site then go to the page it stands in. Cut the whole picture in main.
- Contents that hold no page yet (`getURL()` is empty) answer no debugger command, so nothing waits for one there.
- In a window nobody sees a page draws no frames, and is not told a new size before it draws one: `drawFrame` after a change of width.
- A screenshot gives the page back the size it had as it began, so one of a page whose width may change goes through `pictureInTurn`.
- Tabs brought back after a launch (`BrowserTabStore`) load nothing until shown or worked in, and bring no approval of a site back.
- A picture for a message goes to the main window with the id of the chat the tab belongs to, never to the chat on screen. It counts as added once the message field answers (`browserAnswerPicture`).
