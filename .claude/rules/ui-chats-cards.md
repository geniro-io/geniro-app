---
description: Chats page — agent-drawn cards and their parsers, buttons, proposal cards, text hazards, pictures, recommendations
paths:
  - 'apps/ui/src/renderer/chats/*-payload.ts'
  - 'apps/ui/src/renderer/chats/action-*'
  - 'apps/ui/src/renderer/chats/use-chat-actions*'
  - 'apps/ui/src/renderer/chats/command-confirm-dialog*'
  - 'apps/ui/src/renderer/chats/agent-start-card*'
  - 'apps/ui/src/renderer/chats/agent-resource-card*'
  - 'apps/ui/src/renderer/chats/recommendations-*'
  - 'apps/ui/src/renderer/chats/transcript-groups*'
  - 'apps/ui/src/renderer/chats/geniro-tool*'
  - 'apps/ui/src/renderer/chats/chart-block*'
  - 'apps/ui/src/renderer/chats/metrics-block*'
  - 'apps/ui/src/renderer/chats/comparison-block*'
  - 'apps/ui/src/renderer/chats/gallery-block*'
  - 'apps/ui/src/renderer/chats/a2ui-*'
  - 'apps/ui/src/renderer/chats/use-surface*'
  - 'apps/ui/src/renderer/chats/kept-presses*'
  - 'apps/ui/src/renderer/chats/waiting-presses*'
  - 'apps/ui/src/renderer/chats/local-image-loader*'
  - 'apps/ui/src/renderer/chats/local-picture*'
  - 'apps/ui/src/renderer/chats/markdown-image*'
  - 'apps/ui/src/renderer/chats/picture-sizes*'
  - 'apps/ui/src/renderer/chats/workflow-block*'
  - 'apps/ui/src/renderer/chats/script-*'
  - 'apps/ui/src/renderer/chats/diff-view*'
  - 'apps/ui/src/renderer/chats/approval-card*'
  - 'apps/ui/src/renderer/chats/plan-card*'
  - 'apps/ui/src/renderer/chats/plugin-message-card*'
  - 'apps/ui/src/renderer/chats/plugin-proposal-card*'
  - 'apps/ui/src/renderer/chats/resource-change-card*'
  - 'apps/ui/src/renderer/chats/knowledge-step-card*'
  - 'apps/ui/src/renderer/chats/team-proposal-*'
  - 'apps/ui/src/renderer/chats/team-portrait*'
  - 'apps/ui/src/renderer/chats/team-change-*'
  - 'apps/ui/src/renderer/chats/settled-fold*'
  - 'apps/ui/src/renderer/chats/verdict-*'
  - 'apps/ui/src/renderer/chats/text-hazard*'
  - 'apps/ui/src/renderer/chats/use-one-shot-verdict*'
  - 'apps/ui/src/renderer/chats/task-list*'
  - 'apps/ui/src/renderer/chats/folder-trust*'
  - 'apps/ui/src/renderer/components/stage-status*'
  - 'apps/ui/src/renderer/components/use-near-read*'
  - 'apps/ui/src/renderer/components/when-seen*'
  - 'apps/ui/src/renderer/components/use-retried-read*'
  - 'apps/ui/src/renderer/chats/thread-ui-memory*'
  - 'apps/ui/src/renderer/components/ui/image-viewer*'
  - 'apps/daemon/src/v1/agents/utils/host-plugin*'
  - 'apps/daemon/src/v1/agents/utils/folder-trust*'
  - 'apps/ui/src/renderer/chats/call-answers*'
---

# Chats — cards, artifacts and shells

## Every card

- Each kind has a parser (`*-payload.ts`) that is a twin of the daemon's schema: change both. `isCardEntry` (`transcript-groups.ts`) is the one predicate over card kinds, never a `'task-list' || …` chain. A new card tool also goes in `GENIRO_TOOLS` (`chats/geniro-tool.ts`), which the compiler cannot check.
- An open state derived from data takes a press override (`useThreadOverride`), never a `useState` seeded with it.
- A card that asks approval says what is asked for in its own header wherever it is drawn: the gallery's title row and the dock's thread line stand above that header, never in place of it. Only a question gives its header up to them.
- An answered card starts folded to one plain line saying what came of it, what it was about and when, and under it the note the user typed beside the button, whatever the reader pressed while it waited (user decision). One answered about pages keeps them in sight, in the same block (user decision).
- `standsAcrossTurns` is a twin of the daemon's `PendingApproval.standing`: a card that stands across turns counts as waiting only while no turn streams.
- `VerdictFooter` is the one answer footer: Allow / Don’t allow for a permission, Approve / Decline for a proposal, Next or Send answer / Skip for a question. `useOneShotVerdict` is the one verdict-timing contract.
- **Text hazards** (`chats/text-hazards.ts`, on every card that asks approval): bidi or invisible characters gate Approve until acknowledged, never Deny. The scan covers every string the card can draw, raw, old side included; the banner names codepoints and never prints the character. Join scanned parts with spaces, never newlines, which the scan reports as hidden characters.

## Agent buttons and cards an agent draws

- What is pressable is run state's `actions`, never a fold of the window.
- The components of a `show_ui` card are this design system's primitives, never `@a2ui/react`. A press never changes the card's height, which would move the next button from under the pointer.
- The gallery and pictures load through `LocalImageLoaderContext`; the renderer never fetches one by URL.
- A read a card needs (its form, a picture, a question's page listing) goes through `components/use-retried-read.ts`, and "could not be read" is never said as "deleted".
- Nothing heavy is read ahead of the reader. A new kind of picture is asked for only once its place is near the view and not folded away (`components/use-near-read.ts`), or a long thread costs a paired phone its every byte.
- Only a picture drawn lower than half its frame leaves the frame once it is read, for its own size (user decision), and never one above the text on screen.
- A picture that opens the viewer (`ZOOMABLE_TRIGGER_CLASS`) takes no drag and no long-press menu on a touch screen (`.picture-opener` in `styles/global.css`): iOS starts either under a resting finger, and the swipe that follows scrolls nothing. The viewer's own picture keeps that menu, the only place a phone saves or copies one.
- A comparison's reason stands under its table on every screen, never in a tooltip (user decision).

## Recommendations and lessons

- The dialog of Create cards and Implement right away preselects no project.

## Proposal cards

- A `run_team` Start card names an account other than the chat's and leaving plan mode, and a queue never holds its Start.
- A replacement in a `propose_team` card draws only what changes (user decision), an unknown field under its own name and never dropped, a cut value shown as cut; a member's private instructions never whole.- `pluginCardOf` is the twin of the daemon's `pluginCardInput`: change both.
- `knowledgeStepOf` is the twin of the daemon's `ResourceCardKnowledge`: change both. A knowledge card without it, from before it existed, is drawn as any other resource card.
- A plugin's message and its Start card are drawn from a row that holds only ids: the words are read when the card is, never folded into the transcript, a copy or a search.
- `WORKED_KINDS` (`chats/folder-trust.ts`) is a twin of the daemon's: change both.
