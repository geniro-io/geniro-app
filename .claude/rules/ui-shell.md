---
description: Renderer shell — sections, the main menu, ways back, the phone keyboard and history, the title bar and the alert line
paths:
  - "apps/ui/src/renderer/App.tsx"
  - "apps/ui/src/renderer/app/**"
  - "apps/ui/src/renderer/routing*"
  - "apps/ui/src/renderer/page-chunk*"
  - "apps/ui/src/renderer/keyboard-shrinks-page*"
  - "apps/ui/src/renderer/components/main-menu*"
  - "apps/ui/src/renderer/components/nav-*"
  - "apps/ui/src/renderer/components/section-*"
  - "apps/ui/src/renderer/components/side-column*"
  - "apps/ui/src/renderer/components/use-main-menu*"
  - "apps/ui/src/renderer/components/bottom-tab-bar*"
  - "apps/ui/src/renderer/components/title-bar*"
  - "apps/ui/src/renderer/components/window-drag-strip*"
  - "apps/ui/src/renderer/components/alert-strip*"
  - "apps/ui/src/renderer/components/hardware-keyboard*"
  - "apps/ui/src/renderer/components/use-soft-keyboard-open*"
  - "apps/ui/src/renderer/components/use-visible-viewport*"
  - "apps/ui/src/renderer/components/use-phone-back-entry*"
  - "apps/ui/src/renderer/chats/use-room-over-keyboard*"
  - "apps/ui/src/renderer/chats/message-composer*"
  - "apps/ui/src/renderer/stale-bundle*"
---
# Renderer shell

## Sections and ways between them

- **Five sections** (user decision), the same in the main menu and a phone's tabs (`NAV_ITEMS`): Chats, Tasks, Projects, Agents, Settings. The pages of a section (`sectionPages`) are rows under it in the menu, its first page being the section's own row, and tabs under its header on every client (`section-tabs`, drawn by `SectionHeader` alone; a page of one item keeps its breadcrumb; user decisions). Usage is a section of Settings, which gets no rows in the menu (user decision); there is no More page.
- **The main menu** (`main-menu`, `use-main-menu.ts`) stands beside the page (`nav-menu`) on a wide window and folds to the rail (`nav-rail`) on a narrow one; what the user chose is kept for each of the two apart.
  - Nothing but the user opens or folds a section: folded, it still draws the page on show.
  - From the rail the whole menu opens over the page and moves nothing, on a tap or on →, never a panel for one section; a mouse opens nothing, it only lights a tile and presses it (user decisions). Under the open menu the rail is `inert`.
  - Every row leaves through `leaveFor` (typed text) and `openFromMenu`: from its own section a page shows its list (Chats and Settings keep what is open), from another one it opens as it was left: filter, search, scroll and the open item (user decision). What was deleted meanwhile gives way to the list without a word (`kept`). It lasts for the session alone; a link and a phone's tab open what they always did.
  - ⌘B hides the page's own column where it has one and folds or opens the menu elsewhere.
  - A count stands once: on its page's row, on the section only for the pages that are not drawn (`pagesWait`).
- A link that opens an item on another page notes the jump (`noteJump` in `app/use-way-around.tsx`), and the item's back arrow and the first word of its path ask `useWayBack` first, so both lead to one place.
- A chunk-load failure reloads the page once (`renderer/stale-bundle.ts`); a second one right after shows the error instead of looping.

## Phone keyboard

- A phone surface fixed to the window stands over `visualViewport` while the keyboard is up (`components/use-visible-viewport.ts`): iOS keeps the window as tall under the keyboard and pans the page, Android shrinks the window (`keyboard-shrinks-page.ts`, never asked of iOS), so check both. The app's own page does the same while a field of a chat's pane (`data-chat-page`) is typed in, so the chat's header stays (`useVisiblePage`).
- The message box always keeps its place over the keyboard: what stands over it gives way and scrolls by itself (`data-gives-room`, `chats/use-room-over-keyboard.ts`), so a new block over the field carries that mark.
- That page scrolls by one pixel with no overscroll: without it iOS gives a swipe on the messages to its document, which drags the header off screen. iOS would still scroll the page to the tapped field, unless it finds the field transparent for the frame of the focus (`holdPageStill`).

## Phone history

Each detail page holds one marked entry (`components/use-phone-back-entry.ts`), and every way back goes through `history.back()` (`renderer-overlay-primitives.md` → _Phone history_). The shell's hash sync passes `history.state` through `replaceState`, never `null`.

## Title bar

- Desktop window only, the only drag region (`.app-drag`); a control inside it needs `.app-no-drag`. It carries no title, and never a flex `gap`.
- `TRAFFIC_LIGHT_*` and `TITLEBAR_CONTENT_INSET` live in `shared/contracts.ts` because main positions the buttons; `trafficLightPosition.y` and `h-titlebar` move together. Re-measure before changing them.
- One alert line sits under it (`components/alert-strip.tsx`): the connection outranks resource alerts. It is the one banner that pushes the page down (user decision), never an overlay. It never shows a socket's own words or an address, and stands only after a first failed attempt or drop. A surface drawn over it repeats it, warnings included, without the buttons that leave the surface (`CoveredAlertStrip`).
