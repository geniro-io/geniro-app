---
description: Renderer styling — design tokens only, never hardcoded colours
paths:
  - "apps/ui/src/renderer/**"
  - "apps/ui/.storybook/**"
  - "apps/ui/src/main/native-appearance*"
  - "apps/ui/src/shared/themes*"
---
# Renderer design system — tokens & styling

Style only from design tokens (Tailwind CSS v4, CSS-first `@theme`); never hardcode a colour.

## Tokens and themes

- `styles/themes/<id>.css` is the only source of token values, one file per theme. `styles/global.css` maps them and holds no value. Components never define a token.
- A new theme is a file there plus a row in `shared/themes.ts`.
- A theme is applied only by `renderer/theme/apply-theme.ts` (`data-theme` on `<html>`), which also repaints the window. Never a `.dark` class or the OS media query.
- `ESC[90m` means dim and must never map onto `--ansi-black`. A copy of command output hands over `stripAnsi(text)`.

## Colours

- Every colour, radius and shadow comes from a semantic utility or `var(--token)`. Eslint catches most raw colours, but not a bare string in `style={{}}`.
- `primary` is neutral ink: the primary action and a selected control, never a state.
- Colour carries meaning: `attention` needs the user, `info` is new, working or live, `success` is done or ready, `violet` the third kind (glyphs, dots and fills, never text), `destructive` failed or destroys. A state is never colour alone: it keeps its glyph and its word.
- A soft fill (`bg-*-soft`) carries the hue; text on it stays ink. Hints, counts and placeholders are `text-hint`, at least 4.5:1 on every surface it stands on, hover included, in every theme.
- A coloured accent is a short straight bar or a dot (`AttentionBar`), never a border that follows a rounded corner.
- Floating panels use `popoverSurface` (`shadow-panel-lg`); panels in the page use `shadow-panel-md`.
- A `fixed` element outside the top layer sits under no `backdrop-*`, `filter`, `transform`, `translate`, `will-change` or `contain`: each captures its box.

## Sizes and type

- Shared components use the sheet's pixels (`h-[24px]`, `text-[12px]`), never Tailwind's rem steps: the root font is not 16px.
- Heights and radii are the named utilities of `styles/global.css` (`h-control`, `rounded-card`, …), never a number of a screen's own.
- Type: one `type-*` utility per role. The face is the system font.
- Capitals (`uppercase`) are for the interface's own words. A name someone wrote inside such a caption — a thread, agent, team, project or plugin, a sub-agent's task, an artifact's title — keeps its case with `WRITTEN_NAME_CLASS` (`components/ui/written-name.ts`).

## Phone

- Every press reaches 44×44 through the shared pieces, never a screen's own size: `Button`, `Chip`, `TabStrip`, menu and list rows carry it; a smaller control keeps its look and takes a `*TOUCH_REACH_*` class (`components/ui/touch-reach.ts`), never a hand-made `after:` box. A box never takes a neighbour's visible edge: that control keeps its size and is named for the owner.
- The page is `viewport-fit=cover`: whatever touches the window's edge pads it by `env(safe-area-inset-*)`. `--tab-bar-height` holds the bottom inset, so a surface that ends at the bar adds none.
- `node scripts/stand/cdp.mjs <launch id> reach` lists what breaks this; `align` lists rows off their centre line.

## Focus, motion, layout

- Focus is `focus-outline` on a control, `focus-field` on a field, `focus-outline-inset` inside a clipping scroller, `focus-outline-label` on a press padded past its words. Never a new `ring-*` focus. A ring is drawn for keyboard navigation only (user decision): the `focus-visible:` variant and these utilities ask for `data-keyboard-nav` on the root (`ui/last-input.ts`), which Tab and the arrows set and a press clears, so a focus the app moves by itself after a click or a tap draws none. Never a raw `:focus-visible` for a ring.
- Motion takes the named durations and the one curve (`ease-standard`). A reward for the user's own act may be longer (`--motion-reward`, `--motion-celebrate`), played once. Under reduced motion what travels only fades.
- Nothing loops but `Spinner` and the few marks that move in `steps()`: a loop on every display frame keeps the GPU painting (on iOS `Spinner` is a transform instead: `ui-chats-run-status.md`). A skeleton is static.
- Hover and press change tone only, never position, size or shadow. Nothing shifts the layout: space for what appears later is reserved. One named exception (user decision): the Inbox stack on the chat list (`ui-command-center.md` → _The Inbox_).
- A button working on its press is `Button busy` (`aria-disabled`, keeps width, label and focus), never `disabled`, which drops focus to the page.
- A page's content is one column in the middle of the room the page has (`mx-auto` with a greatest width, by what is read: take a neighbouring page's), never pinned to one side. A list of one-line rows in groups (Tasks, Knowledge, MCP servers) fills the width instead; a document or a task opened from it is again one centred column of words, its form and its versions too.

## Redesign: build to the reference

- A screen the redesign covers is built to its reference in `docs/redesign/` (start at its `README.md`), never to taste. Every reference image is reproduced on a stand at the same theme, width and state and shown beside it in the pull request. A difference is fixed or named for the owner; none ships unnamed.
- A decision in `docs/redesign/spec.md` wins over an older rule line: rewrite that line in the same pull request.

## Class names

- Compose with `cn()` and express variants with `cva`; never string-concatenate classes or branch long literals with ternaries.
