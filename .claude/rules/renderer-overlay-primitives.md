---
description: Placement internals of the menu/popover/dialog/bottom-sheet primitives
paths:
  - "apps/ui/src/renderer/components/ui/menu.tsx"
  - "apps/ui/src/renderer/components/ui/popover.tsx"
  - "apps/ui/src/renderer/components/ui/dialog.tsx"
  - "apps/ui/src/renderer/components/ui/context-menu.tsx"
  - "apps/ui/src/renderer/components/ui/bottom-sheet.tsx"
---
# Overlay primitives — placement contracts

## Placement

- `menu` and `popover` keep their panel inside the window: the requested side if it fits, a flip only to a side with more room, then a cap with inner scroll. The natural height is measured with any cap lifted (`panel-placement.ts`); an unmeasured height means "not known yet", not "fits nowhere".
- The window's bottom is `panelFloor()` (the phone's tab bar while it stands), never `window.innerHeight`, which stays only in an upward panel's `bottom:` offset.
- A floating panel is placed in two commits and the first is unplaced: a new correction in the placement effect must skip it, or it freezes a measurement of a panel that was never there.
- A submenu shifts up before it shrinks, and never covers the panel that holds its row. Where neither side fits (a phone) it is laid over that panel with a back row and opens on a press or Enter only, never on hover.
- On a phone-width window a `viewport` popover spans the window; a caller never adds its own phone width.
- A long list over a working chat scrolls in a box of its own: the popover takes `contentScrolls` and its content holds a `min-h-0 overflow-y-auto` box without rounded corners. Chromium starts a scroll clipped by rounded corners only once the main thread answers, and a chat with agents at work redraws all the time. A wheel listener that may cancel (`passive: false`) holds every scroll under it the same way: attach it only while it has something to turn.
- A clipping scroller provides `MenuAnchorContext` as `viewport`, so menus inside go `fixed`.
- Inside a CSS `zoom` a `fixed` panel undoes it (`counterZoomStyle`).

## Top layer

- Viewport popovers, floating menus, dialogs, sheets and the tooltip stand in the top layer (`top-layer.ts`), so no ancestor's `transform` or `z-index` reaches them.
- A panel placed by its own inline box takes `TOP_LAYER_PANEL`: without `h-auto` WebKit sizes it to nothing, so every floating menu on an iPhone opens as an empty strip. jsdom lays nothing out; only a real WebKit stand checks the height.

## Closing and focus

- A press inside a frame never reaches this document: a panel with its own outside-press listener also calls `closeOnFrameFocus`. A press inside a modal opened above a panel counts as inside it (`modal-above.ts`).
- A popover leaves focus where it was and gives it back on close. `focusInside` (off by default: a hover-opened panel never takes focus) moves focus in only when a key opened it: the opener matches `:focus-visible` and the last input was a key, not a press (`pointerWasLastInput`; a control keeps `:focus-visible` after Escape gives focus back, so a later click on it is no key). It never takes focus the user moved elsewhere before the panel mounted. It is only for a panel whose first control merely edits; one whose first control commits, destroys or navigates leaves focus on the trigger. A new task's Labels menu takes focus only while no label is picked: with one, its first control is a chip's Remove. A new panel states which it is.
- An overlay swallows the auto-repeat of the key that opened it (`swallowHeldKey`) until that key is released or another is pressed, never at another key's release (a chord's Shift), so a held Enter never presses the control that took focus. `useFocusBack` (a rename or comment field closed by a key) does the same before it focuses its control.
- Escape closes only the top layer. A control whose Escape means "abandon this edit" calls `preventDefault()` + `stopPropagation()`, or it closes the dialog under it and loses the draft.
- A dialog gives focus back to its opener, else to the app's content. "Focus on nothing" is always read through `focusOnNothing`, never `document.body` alone.
- A dialog is named by its title, or by `label` where the title holds more than its name.
- On a touch screen a dialog never focuses a typing field as it opens: that raises the keyboard.

## A dialog whose request is on its way

- It takes `closeHeld`, never a no-op `onClose` (`dialog-close-held.spec.ts`): the ✕ is held like a busy button, and ✕, Escape, backdrop and the tab bar close nothing.

## Phone history

- A full-screen or `viewer` dialog and a bottom sheet each hold a browser history entry while open (`usePhoneBackEntry`): Back closes the top one, every other way out pops the entry, and `onClose` runs once. So does any other dismissible dialog opened inside one of them, or on any screen of a phone: `App` provides `DialogTakesBackContext` once around the screens, and a screen's own spec draws it in `__tests__/in-the-shell.tsx`. Left out: what the shell opens by itself (What's new, the guide, held runs, the MCP migration) and a question a Back opens ("Leave without saving?" in Teams, Knowledge and `Dialog`, the plugin editor's and the Stages dialog's discard questions). A dialog that asks before it drops a draft says so through `Dialog`'s `draft`: no way out takes its entry ahead of that question, a Back over the question is Keep editing, and the tab bar, which has asked already, closes it without a second question.
- A platform Back takes focus off a text field before it closes its page, so what saves on blur saves as under ‹. A dialog whose typed words it would lose asks the tab bar's question first and goes forward onto its own entry; the question takes none, a Back over it is Keep editing, and a tab press withdraws it to ask itself. A dialog that asks from its own `onClose` passes `asksOnClose` (or `draft`), or a Back asks twice.
- During a hold the platform's Back closes nothing, however often it is pressed (`usePhoneBackHold`; a burst that queues while the page is stalled can still get past it): each takes one of `HELD_SPARES` spare entries and the hold goes forward again, and the shell reads no route from that traversal (`keepsHeldAddress`). The spares are stepped back when the hold ends, a task later, unless the address changed by then: they stay in the history then, and a Back that lands on one goes on past them all (`passSpares`). Never push an entry after a Back with no press since: a browser's own Back skips every entry of the page from then on.
- A confirm about the open thread (Archive, Delete, Send now that stops sub-agents) takes the first Back itself; a Back or ‹ that leaves that thread withdraws it, unless its request is already on its way.
- A pick that closes a sheet leaves its entry in place (`passWhenClosed`): popping it would race whatever the pick opens. A page whose address names what is picked on it says so (`addressFollowsPicks`), or the changed address would read as a navigation and one Back would do nothing.- A way back never waits on the browser alone: a tab iOS restored takes `navigation.traverseTo` and does nothing, so a close that has not landed in `LANDING_MS` closes the page anyway.
- A reload and a tab press leave entries behind (a window's outlives the window). A page or layer takes over its own leftover only when every entry above it is a leftover at the address on screen (until the first press, also the one the tab arrived at: a chat reports its own late); else it pushes. A Back that closed an open layer stops where that layer was opened from. The app may have moved under an open layer (the thread was archived, a notification opened another), so the shell reads no route from an entry of a layer that was open as the Back landed and writes the address on show there (`keepsHeldAddress`). `use-phone-back-entry.histories.spec.tsx` runs a matrix of such histories.
- A Back the browser animated itself (a phone's edge swipe, `hasUAVisualTransition`) has already shown the page under it, so `drawSettled` ends at once what the app starts to animate for it: a screen shown again from `hidden` replays its enter animations, a closed sheet its exit. `history.back()` never raises it; a `WKWebView`'s `_beginBackSwipeForTesting` in the iOS simulator does. What the swipe uncovers is the browser's picture of the last frame painted before the page took its entry: a chat opened straight away takes it over the startup screen, which a phone therefore draws as the chat list's outline (`StartupScreen`). One blank frame can still follow the swipe: WebKit takes its picture away and puts the page back on two separate replies (`endSwipeGesture`), and no page code orders them.
- Check a change here with a browser-initiated Back (`chrome.tabs.goBack`), never `history.back()` alone.
- With no press at all a Back leaves the app, and no history entry can prevent it.

## Tab bar

- Dialogs and sheets end above it and lay their scrim over it with `pointer-events: none`: a tab press still reaches it and closes the layers. "Leave without saving?" is asked only where that loses typed words, closes by itself once nothing would be lost, and takes a Back as Keep editing. A field or a card that takes words says whether it holds any and whether they stay (`holdsWords`), so nothing is asked once they are kept, sent, skipped or erased; any other field counts from the first letter typed until its window closes, and as lost. `kept` promises that the words are in their field again once its window is reopened, also after the daemon or the browser's storage refused them: leaving drops them silently otherwise. A new one joins `leave-windows.acceptance.spec.tsx`.
- A surface holding a chat's field, a dismissible dialog, a bottom sheet and a phone page give the keyboard the bar's height only as the window shrinks, and take the bar back only once the window has its height again (`useHeldTabBar`: `null` in sight, else the px not yet given back). Moving it at the focus, or all at once past a threshold, moves the field and moves it back. A size limit follows the same figure, never the focus: the bottom sheet's cap grows by `--keyboard-taken`.
- What scrolls a card to its field waits for the keyboard after a tap that raises one (`focusBringsKeyboard`), as the block above a question does.
