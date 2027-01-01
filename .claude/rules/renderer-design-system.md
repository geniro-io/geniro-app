---
description: Renderer styling — design tokens only, never hardcoded colours
paths:
  - "apps/ui/src/renderer/**"
  - "apps/ui/.storybook/**"
---
# Renderer design system — tokens & styling

Style only from design tokens (Tailwind CSS v4, CSS-first `@theme`); never hardcode a colour.

## Tokens and themes

- `styles/themes/<id>.css` is the only source of token values, one file per theme, and every file declares the same tokens (a missing one silently falls back to light). `styles/global.css` maps them in `@theme inline` and holds no value. Components never define a token.
- The light theme's values are also the artifact page's fallbacks (`FALLBACK` in the daemon's `artifact-runtime.ts`): change them together.
- A new theme is a file there plus a row in `shared/themes.ts`.
- The theme marker is `data-theme` on `<html>`, written only by `renderer/theme/apply-theme.ts`. Never a `.dark` class or the OS media query.

## Colours

- Every colour, radius and shadow comes from a semantic utility or `var(--token)`. Raw hex, `rgb()`, `hsl()`, `oklch()`, `oklab()` are banned; eslint catches most, but not a bare string in `style={{}}`. Non-colour arbitrary values are fine.
- `primary` is neutral ink: the primary action and a selected control, never a state.
- Colour carries meaning: `attention` needs the user, `info` is new, working or live, `success` is done or ready, `violet` the third kind (glyphs, dots and fills, never text), `destructive` failed or destroys. A state is never colour alone: it keeps its glyph and its word.
- Change kinds New / Improved / Fixed / Internal and memory types Project / Reference / Feedback / About you are sky / green / violet / neutral; states working / completed / needs you / failed / stopped are sky / green / caramel / crimson / neutral.
- A soft fill (`bg-*-soft`) carries the hue; text on it stays ink. Hints, counts and placeholders are `text-hint`, at least 4.5:1 on every surface it stands on, hover included, in every theme.
- Surfaces: `bg-window` behind side columns and the title bar, `bg-sidebar`, `bg-background` the page, `bg-card` a block or field, `bg-accent` hover and selected.
- A coloured accent is a short straight bar or a dot (`AttentionBar`), never a border that follows a rounded corner.
- Floating panels use `popoverSurface` (`shadow-panel-lg`); panels in the page use `shadow-panel-md`.
- A `fixed` element outside the top layer sits under no `backdrop-*`, `filter`, `transform`, `translate`, `will-change` or `contain`: each captures its box.

## Sizes and type

- Shared components use the sheet's pixels (`h-[24px]`, `text-[12px]`), never Tailwind's rem steps: the root font is 15px.
- Heights: `h-control` 28, `h-field` 32, `h-menu-item` 30 (44 on a phone), `min-h-row` 44, `h-page-header` 46, `h-touch` 44. Radii: `rounded-sm` 4, `rounded-md` 6, `rounded-control` 7, `rounded-lg` 8, `rounded-card` 10, `rounded-dialog` 14, `rounded-sheet` 16.
- Type: one `type-*` utility per role. The face is the system font.
- Capitals (`uppercase`) are for the interface's own words. A name someone wrote inside such a caption — a thread, agent, team, project or plugin, a sub-agent's task, an artifact's title — keeps its case with `WRITTEN_NAME_CLASS` (`components/ui/written-name.ts`) (user decision).

## Phone

- Every press reaches 44×44 through the shared pieces, never a screen's own size: `Button`, `Chip`, `TabStrip`, menu and list rows carry it; a smaller control keeps its look and takes a `*TOUCH_REACH_*` class (`components/ui/touch-reach.ts`), never a hand-made `after:` box. A box never takes a neighbour's visible edge: that control keeps its size and is named for the owner.
- The page is `viewport-fit=cover`: whatever touches the window's edge pads it by `env(safe-area-inset-*)`. `--tab-bar-height` holds the bottom inset, so a surface that ends at the bar adds none.
- Below `sm` a field, select and stepper are 34px, a segmented control 30, a setting row at least 52, and a select opens a `BottomSheet`.
- `node scripts/stand/cdp.mjs <launch id> reach` lists what breaks this; `align` lists rows off their centre line.

## Focus, motion, layout

- Focus is `focus-outline` on a control, `focus-field` on a field, `focus-outline-inset` inside a clipping scroller, `focus-outline-label` on a press padded past its words. Never a new `ring-*` focus. A ring is drawn for keyboard navigation only (user decision): the `focus-visible:` variant and these utilities ask for `data-keyboard-nav` on the root (`ui/last-input.ts`), which Tab and the arrows set and a press clears, so a focus the app moves by itself after a click or a tap draws none. Never a raw `:focus-visible` for a ring; a text field always shows its focus.
- Motion: fast 120ms, base 160–180, panel 200–220, one curve (`ease-standard`); leaving is a third faster (`ui/use-presence.ts`). A reward for the user's own act may be longer (`--motion-reward`, `--motion-celebrate`), played once. Under reduced motion what travels only fades.
- Nothing loops but `Spinner` and the few marks that move in `steps()`: a loop on every display frame keeps the GPU painting (on iOS `Spinner` is a transform instead: `ui-chats-run-status.md`). A skeleton is static.
- Hover and press change tone only, never position, size or shadow. Nothing shifts the layout: space for what appears later is reserved. One named exception (user decision): the Inbox stack on the chat list (`ui-chats-layout.md` → _The Inbox_).
- A button working on its press is `Button busy` (`aria-disabled`, keeps width, label and focus), never `disabled`, which drops focus to the page.
- A page’s content is one column in the middle of the room the page has (`mx-auto` with a greatest width), whatever stands beside it; it is never pinned to one side. The width follows what is read: about 680 for settings, 968 for rows with a switch at their end, 1072 for a project, 1480 for cards and tables. A list of one-line rows in groups (Tasks, Knowledge, MCP servers) fills the width instead, its bands 8px from the page's edges; a document or a task opened from it is again one centred column of 768px of words, its form and its versions too.
- Whatever stands in one row shares one centre line: build it on `ui/row.tsx`.
- A fold chevron points RIGHT while folded and DOWN while open, on every fold (`FoldChevron`), never an icon of a site's own.

## Redesign: build to the reference

- A screen the redesign covers is built to its reference in `docs/redesign/` (start at its `README.md`), never to taste. Every reference image is reproduced on a stand at the same theme, width and state and shown beside it in the pull request. A difference is fixed or named for the owner; none ships unnamed.
- A decision in `docs/redesign/spec.md` wins over an older rule line: rewrite that line in the same pull request.

## Class names

- Compose with `cn()` and express variants with `cva`; never string-concatenate classes or branch long literals with ternaries.
