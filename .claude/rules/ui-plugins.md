---
description: Plugins in the renderer — the block, the strip, when a plugin runs on screen, the manager's projects, review and press status
paths:
  - "apps/ui/src/renderer/chats/plugin-*"
  - "apps/ui/src/renderer/chats/use-plugin-*"
  - "apps/ui/src/renderer/components/plugin-summary*"
  - "apps/ui/src/renderer/project-plugins/**"
  - "apps/ui/src/renderer/settings/plugins-*"
  - "apps/ui/src/renderer/settings/plugin-data-*"
---
# Plugins in the renderer

- A block draws only through `SurfaceBody` over `plugin-surface.ts`; a link opens only when its resolved URL is http(s). A block shows no stored media, so a picture, video or sound is drawn as a line saying so, and a template draws only its first rows (`rowLimit`), a list's or an object's alike. The data itself is never cut: a binding or a button may point past them.
- The folders dialog saves over the file as it stands only while its folders are the ones the user edited from. Folders changed elsewhere, compared as sets since a file may name one twice, hold Save until the user picks a list, also in a dialog nobody edited.
- A file that no longer reads keeps its block, drawn from its approved copy; one never approved has no block, only its Settings row. The Enable switch shows `enabled` alone, never the approval, so any block still on screen can be switched off while its `plugin.yaml` reads.
- A plugin runs its data command when a place showing it comes on screen and on its timer (its check also on its schedule, without a screen), only while it is approved, the window is visible and the daemon is in reach (back in reach, it runs at once): in Details while they are open and its block is unfolded or alone on its page, whichever page is shown (closed, the inspector stays mounted but hidden over plugins with a page, so typed text stays, and runs nothing); in the strip while its thread is open, the inspector closed too; for all projects while the manager's chat is on show, at most four requests at once from one client over all projects together (`plugin-queue.ts`). One owner of the timer per plugin and thread, or plugin and project (`use-plugin-runs.ts`). The schedule's form, like the folders dialog, holds Save when its days or times moved elsewhere until the user picks.
- While an open page is on screen its blocks are read again on a timer: a hand edit raises no event, and the page must lose its network.
- The strip, in a chat and at the manager, is drawn by Geniro from the approved `summary`, never by the author's page. At the manager it is one button per project — name, and a check or how many need a look, never a figure — which opens Details at that project (user decision), under the chips of the shelf, in one row that scrolls sideways on every width, never wrapped; no segment gives way to another, so a name or the words beside a count are never cut to make room; their order is taken when the chat comes on show and never changes while it is (`part-order.ts`). In Details a new order is CSS `order` alone: a frame moved in the DOM reloads and loses what was typed.
- A project has one colour at the manager (line, Details, cards, Inbox): its chat group's (`project-colors.ts`, user decision): the group the project names, else the one that files its folder, or one of the palette when it has neither.
- Two projects can hold one plugin, so whatever a screen keeps of a plugin (fold, frame, press, Open large) goes by `PluginRuns.keyOf`, never by its slug alone.
- A saved edit or a changed file opens `PluginReviewDialog` before anything runs; last data stays drawn dimmed.
- The editor and the review a block opens are held by the page (`plugin-dialogs.tsx`), not the block, which goes with its panel, its list or its plugin. The editor reads its file once per opening: a new `api` after a daemon restart must not replace typed text.
- A refusal for the file's state (`PLUGIN_NOT_APPROVED`, `PLUGIN_DISABLED`, …) reads the blocks again, since an edit made by hand raises no event. A refusal shown on a block goes once that block's state or hash moves.
- How the buttons went is one row under them, whose place is kept while it is empty; the rest opens over the page (`plugin-press-status.tsx`), so a press never moves the block below. On a phone its press is the row itself, never a box reaching over the button above. Its words are neutral and only the glyph takes the state's colour, which does not read on the panel.
- The review names and shows one version: the file as last read, never the name it was opened with. A failed Approve is told in the hint's place, held at the taller text, so its buttons do not move.
