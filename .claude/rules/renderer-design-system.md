---
description: Renderer styling — design tokens only, never hardcoded colours
paths:
  - "apps/ui/src/renderer/**"
  - "apps/ui/.storybook/**"
---

# Renderer design system — tokens & styling

Style only from design tokens (Tailwind CSS v4, CSS-first `@theme`); never hardcode a colour.

## Tokens and themes

- `styles/themes/<id>.css` is the only source of token values, one file per theme. `styles/global.css` maps them to utilities in `@theme inline` and holds no value of its own. Components never define a token.
- Adding a token: add it to every file in `styles/themes/` and to the `@theme inline` map, then reference it. The light theme's values are also the artifact page's fallbacks (`FALLBACK` in the daemon's `v1/agents/utils/artifact-runtime.ts`, pinned by its spec), so the two change together.
- Every theme file declares the same tokens; a missing one silently falls back to light. `styles/themes/theme-tokens.spec.ts` catches it.
- Adding a theme: a file in `styles/themes/` plus a row in `shared/themes.ts` (id, label, appearance, window background). `shared/themes.spec.ts` fails if they disagree.
- The theme marker is `data-theme` on `<html>`, written only by `renderer/theme/apply-theme.ts`. Never use a `.dark` class or the OS media query; Tailwind's `dark:` is re-keyed onto `data-theme`. A component that must name the theme uses that module's hooks.

## Colours

- Every colour, radius and shadow comes from a semantic utility (`bg-primary`, `text-muted-foreground`, `shadow-panel-sm`) or `var(--token)`.
- Raw hex / `rgb()` / `hsl()` / `oklch()` / `oklab()` are banned. The `no-restricted-syntax` override in `eslint.config.mjs` catches them in Tailwind arbitrary values and `#hex` literals, but not a bare `rgb(…)`-style string (e.g. in `style={{}}`) — never write one.
- Non-colour arbitrary values are fine (`size-[26px]`, `shadow-[0_0_0_1px_var(--border)]`).
- Floating panels use the shared `popoverSurface` constant (`components/ui/popover.tsx`: `shadow-panel-lg` + `border-border/60` hairline). Panels that sit in the page (dialog) use `shadow-panel-md`.
- A control that opens a `fixed` panel (`anchor="viewport"`) sits under no `backdrop-*`, `filter`, `transform`, `translate`, `will-change` or `contain`: each captures the panel's box, so it lands far from its trigger and is clipped by the scroller.

## Roles: colour, size, focus, motion

- `primary` is neutral ink: the primary action and a selected or checked control. Never a state.
- Colour carries meaning: `attention` needs the user (an approval, a question, an unread mark), `info` is new, working or live, `success` is done or ready, `violet` is the third kind (Fixed, Feedback), `destructive` failed or destroys. A state is never colour alone: it keeps its glyph and its word. `violet` is for glyphs, dots and fills, never text.
- A coloured accent on a new surface is a short straight bar or a dot, never a border that follows a rounded corner.
- Heights: `h-control` (28px: button, select, chip, stepper) and `h-field` (32px: text field). Radii: `rounded-md` 6 (tag), `rounded-control` 7 (button), `rounded-lg` 8 (field, menu item), `rounded-card` or `rounded-xl` 10 (block), `rounded-dialog` 14.
- Focus is `focus-outline` on a control and `focus-field` on a field (`styles/global.css`); never a new `ring-*` focus.
- Motion: a `transition-*` utility takes the theme's default duration and curve; `duration-fast|base|panel` and `ease-standard` name the others; a surface appears with `animate-fade-in`. Hover and press change tone only, never position, size or shadow, and nothing shifts the layout: a button working on its press is `Button busy`, which keeps its width.
- Whatever stands in one row shares one centre line: `items-center` and no vertical margin on an item. `node scripts/stand/cdp.mjs <cdp port> align` lists the rows on screen that break it.

## Redesign in progress: build to the reference

- The redesign's decisions, mock pages and reference screenshots are in `docs/redesign/`; start at its `README.md`. A screen the redesign covers is built to its reference, never to taste: geometry, order, copy and states from the reference image and the mock page's CSS, colour from the tokens by meaning.
- Every reference image of the screen is reproduced on a stand at the same theme, viewport width and state, and shown beside the reference in the pull request and the card report. A difference is fixed or named for the owner; none ships unnamed.
- A decision in `docs/redesign/spec.md` wins over an older rule line: rewrite that line in the same pull request.

## Class names

- Compose with `cn()` (`components/ui/utils.ts`) and express variants with `cva`; never string-concatenate classes or branch long literals with ternaries.
