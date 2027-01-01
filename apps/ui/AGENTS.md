# apps/ui

The Electron app: main process, preload and React renderer (electron-vite). This file keeps what holds for every change to the renderer. The main process: `apps/ui/src/main/AGENTS.md`. Which rule and files a task needs: `docs/code-map.md`.

## Renderer shell

Sections, the main menu, the phone keyboard and history, the title bar: `ui-shell.md`. The chat list and system notifications: `ui-chat-list.md`. Settings keys: `settings-keys.md`. Usage: `ui-usage.md`.

- **The phone page is not a secure context** (the gateway serves plain http): use `renderer/random-id.ts`, never `crypto.randomUUID`, and `renderer/clipboard.ts`, never `navigator.clipboard`. A secure-context-only API passes every test and fails only on the phone.
- A page of the shell is a `pageChunk` drawn inside a `SectionPage` (`renderer/page-chunk.tsx`, `renderer/components/section-page.tsx`): its code is read ahead while the window is idle, and its header stays on screen meanwhile. A bare `lazy` blanks the page on its first visit.
- Phone is below `sm`: pages under `components/bottom-tab-bar.tsx`; above it the main menu, a list where the page has one, and the content.
- An address once given out keeps opening (`#/stats`, `#/more`, `#/workflows`, `#/settings/mcp` in `routing.ts`).
- On screen: Needs you, MCP servers, CLIs, Usage, Saved prompts, Initiative, Later, Phone access. In code, wire and storage these stay inbox, mcp, agents, stats, fastActions, epic, backlog, remote-access.
- **Technical terms stay** (user decision; developers use the app): worktree, CLI, sub-agent, MCP server and artifact are never replaced by everyday words (“separate copy”, “app”, “helper”, “connection”, “page”) in anything a person reads: screens, daemon and main-process messages, `docs/features/`. “Page” and “app” keep their other meanings (a web page, a screen of Geniro, a plugin’s page, the Geniro or Slack app). A thread is a “chat” on screen.
- A script never focuses a field when that raises a keyboard nobody asked for (`focusRaisesKeyboard`). On a phone every way back goes through `history.back()` (`components/use-phone-back-entry.ts`).
- The window never scrolls (`html, body, #root { overflow: clip }`). A full-screen view scrolls an outer pane and caps width with a separate inner column, never one element for both.
- Keyboard shortcuts are rows of `shared/shortcuts.ts`, read by the menu, the matchers, the ⌘/ dialog and every `Kbd`; never spell a chord anywhere else. Window-wide chords go through `useGlobalChord`. A bare key never acts inside a text field, the terminal or the browser pane, except in an empty message field that shows a suggested reply, where Tab and → take it and Esc hides it; Esc stops a turn only from the thread composer with nothing open above it.
- In-app notices go through the one host (`useNotice`), never placed by a screen.
- A Settings note under a control is one line: what flipping it does, plus the one consequence nobody would guess.
- Lists are the daemon's: read again on their announce and after a reconnect, never by polling; process figures are polled only while their panel is open.

## Specs

- `src/__tests__/setup.ts` gives each file Node's own globals, a new jsdom window (`fresh-globals.ts`) and a fresh module registry. Pin a time zone with `vi.stubEnv('TZ', …)`. A package that keeps state of its own between files (`refractor`'s grammars) goes into `server.deps.inline`. What a file must put back, and time limits: root `AGENTS.md` → _Testing conventions_.
- jsdom computes no layout: a spec pins the DOM fact that decides a layout (which element scrolls, the class, document order), never a measured position.

## Projects and the board

`ui-tasks-board.md`. What other screens touch:

- Pickers read `useProjectRefs`, so an autosave of a project's texts never re-renders Chats.
- The new-chat composer holds its project as `{projectId, source}`: picking one by hand moves the folder to that project's, a later folder change keeps the project and the pill names both, `folder` sends nothing (the daemon resolves it the same way), a cleared chip sends an explicit null.

## Design system

`renderer-design-system.md`, `renderer-components.md`.
