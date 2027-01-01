---
description: Placement internals of the menu/popover/dialog/bottom-sheet primitives
paths:
  - "apps/ui/src/renderer/components/ui/menu*"
  - "apps/ui/src/renderer/components/ui/popover*"
  - "apps/ui/src/renderer/components/ui/dialog*"
  - "apps/ui/src/renderer/components/ui/context-menu*"
  - "apps/ui/src/renderer/components/ui/bottom-sheet*"
  - "apps/ui/src/renderer/components/ui/top-layer*"
  - "apps/ui/src/renderer/components/ui/panel-placement*"
  - "apps/ui/src/renderer/components/ui/modal-above*"
  - "apps/ui/src/renderer/components/use-phone-back-entry*"
  - "apps/ui/src/renderer/use-leave-windows*"
  - "apps/ui/src/renderer/components/bottom-tab-bar*"
  - "apps/ui/src/renderer/components/hover-popover*"
  - "apps/ui/src/renderer/components/ui/frame-focus*"
  - "apps/ui/src/renderer/components/ui/held-key*"
  - "apps/ui/src/renderer/components/ui/return-focus*"
  - "apps/ui/src/renderer/components/overlay-closers*"
  - "apps/ui/src/renderer/components/hardware-keyboard*"
---
# Overlay primitives — placement contracts

## Placement

- The window's bottom is `panelFloor()` (the phone's tab bar while it stands), never `window.innerHeight`.
- On a phone-width window a `viewport` popover spans the window by itself. A caller never adds its own phone width.
- A long list over a working chat scrolls in a box of its own: the popover takes `contentScrolls` and its content holds a `min-h-0 overflow-y-auto` box without rounded corners. Chromium starts a scroll clipped by rounded corners only once the main thread answers, and a chat with agents at work redraws all the time. A wheel listener that may cancel (`passive: false`) holds every scroll under it the same way: attach it only while it has something to turn.
- A clipping scroller provides `MenuAnchorContext` as `viewport`, so menus inside go `fixed`.

## Top layer

- A panel placed by its own inline box takes `TOP_LAYER_PANEL`: without `h-auto` WebKit sizes it to nothing, so every floating menu on an iPhone opens as an empty strip. jsdom lays nothing out; only a real WebKit stand checks the height.

## Closing and focus

- A press inside a frame never reaches this document: a panel with its own outside-press listener also calls `closeOnFrameFocus`.
- A popover's `focusInside` is only for a panel whose first control merely edits; one whose first control commits, destroys or navigates leaves focus on the trigger. A new panel states which it is.
- What moves focus as it opens or closes by a key swallows that key's auto-repeat (`swallowHeldKey`, or `useFocusBack` for a rename or comment field), or a held Enter presses the control that took focus.
- A control whose Escape means "abandon this edit" calls `preventDefault()` + `stopPropagation()`, or it closes the dialog under it and loses the draft.
- "Focus on nothing" is always read through `focusOnNothing`, never `document.body` alone.
- A dialog is named by its title, or by `label` where the title holds more than its name.

## Phone history

- A dismissible dialog on any screen of a phone holds a history entry too, through `DialogTakesBackContext`, which `App` provides once: a screen's own spec draws it in `__tests__/in-the-shell.tsx`. A dialog that asks before it drops a draft says so through `Dialog`'s `draft`, and one that asks from its own `onClose` passes `asksOnClose`, or a Back asks twice.
- Never push an entry after a Back with no press since: a browser's own Back skips every entry of the page from then on.
- A confirm about the open thread (Archive, Delete, Send now that stops sub-agents) takes the first Back itself; a Back or ‹ that leaves that thread withdraws it, unless its request is already on its way.
- A pick that closes a sheet leaves its entry in place (`passWhenClosed`): popping it would race whatever the pick opens. A page whose address names what is picked on it says so (`addressFollowsPicks`), or the changed address would read as a navigation and one Back would do nothing.
- Check a change of the phone's history with a browser-initiated Back (`chrome.tabs.goBack`), never `history.back()` alone. `history.back()` never raises `hasUAVisualTransition` (a phone's edge swipe); a `WKWebView`'s `_beginBackSwipeForTesting` in the iOS simulator does.
- One blank frame can still follow that swipe and no page code can order it away: WebKit takes its picture away and puts the page back on two separate replies (`endSwipeGesture`).
- With no press at all a Back leaves the app, and no history entry can prevent it.

## Tab bar

- A field or a card that takes words says whether it holds any and whether they stay (`holdsWords`), or the tab bar asks "Leave without saving?" wrongly. `kept` promises that the words are in their field again once its window is reopened, also after the daemon or the browser's storage refused them: leaving drops them silently otherwise. A new one joins `leave-windows.acceptance.spec.tsx`.
- What scrolls a card to its field waits for the keyboard after a tap that raises one (`focusBringsKeyboard`).
