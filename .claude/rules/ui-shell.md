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
  - "apps/ui/src/renderer/use-leave-windows*"
  - "apps/ui/src/renderer/components/came-from*"
---
# Renderer shell

## Sections and ways between them

- **Five sections** (user decision), the same in the main menu and a phone's tabs (`NAV_ITEMS`): Chats, Tasks, Projects, Agents, Settings. The pages of a section (`sectionPages`) are rows under it in the menu and tabs under its header on every client, drawn by `SectionHeader` alone (user decisions). Usage is a section of Settings, which gets no rows in the menu (user decision). There is no More page.
  - The logo is no row of the menu (user decision): on the Mac it stands in the title bar after the window buttons, the menu's button beside it; with no title bar it heads the menu and the rail.
  - From the rail the whole menu opens over the page and moves nothing, never a panel for one section; a mouse opens nothing, it only lights a tile and presses it (user decisions).
  - Every row of the menu leaves through `leaveFor` and `openFromMenu`: from its own section a page shows its list (Chats and Settings keep what is open), from another one it opens as it was left (user decision).
- A link that opens an item on another page notes the jump (`noteJump` in `app/use-way-around.tsx`), and the item's back arrow and the first word of its path ask `useWayBack` first, so both lead to one place.

## Phone keyboard

- A phone surface fixed to the window stands over `visualViewport` while the keyboard is up (`components/use-visible-viewport.ts`): iOS keeps the window as tall under the keyboard and pans the page, Android shrinks the window (`keyboard-shrinks-page.ts`, never asked of iOS), so check both.
- The message box always keeps its place over the keyboard: what stands over it gives way, so a new block over the field carries `data-gives-room` (`chats/use-room-over-keyboard.ts`).

## Phone history

The shell's hash sync passes `history.state` through `replaceState`, never `null`.

## Title bar

- The title bar stands in the desktop window only and is the only drag region (`.app-drag`). A control inside it needs `.app-no-drag`. It carries no title, and never a flex `gap`.
- `TRAFFIC_LIGHT_*` and `TITLEBAR_CONTENT_INSET` live in `shared/contracts.ts` because main positions the buttons; `trafficLightPosition.y` and `h-titlebar` move together. Re-measure before changing them.
- The alert line under the title bar (`components/alert-strip.tsx`) is the one banner that pushes the page down (user decision), never an overlay.
