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

- While an open page is on screen its blocks are read again on a timer: a hand edit raises no event, and the page must lose its network.
- The strip, in a chat and at the manager, is drawn by Geniro from the approved `summary`, never by the author's page. At the manager it is one button per project, with a check or how many need a look and never a figure, which opens Details at that project (user decision).
- A project has one colour at the manager (line, Details, cards, Inbox): its chat group's (user decision).
- Two projects can hold one plugin, so whatever a screen keeps of a plugin (fold, frame, press, Open large) goes by `PluginRuns.keyOf`, never by its slug alone.
