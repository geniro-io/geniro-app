---
description: Storybook story conventions for renderer components
paths:
  - "apps/ui/src/renderer/**/*.stories.tsx"
  - "apps/ui/.storybook/**"
---
# Component stories

- `components/catalog-coverage.spec.ts` fails when a component has no story, a story outlives its component, or either is filed outside its namespace (`Primitives/`, `Components/`, `Foundations/`).
- A shared component's main story shows every state of the design-system sheet (`docs/redesign/shots/step-13/`) in both themes at once: `ThemePair`, `StateGrid` and `PhoneWidth` from `renderer/__stories__/sheet.tsx`. Hover, press and focus are held with `data-preview="hover|active|focus"`. A surface portalled to the body follows the toolbar's theme, and its story says so.
- A story with open/close state drives it from a stateful wrapper, or opens by default. One that opens a modal gives its wrapper a height (`h-[420px]`); `docs.story.inline = false` does not fix it.
- `renderer/__stories__/` is scanned by Tailwind for the catalog only. `.storybook/catalog.css` re-enables the document scrolling `global.css` clips; override anything else the app's base layer does to the document there.
- `renderer/__fixtures__/preload-stub.ts` is the one `window.geniro` double, typed as `GeniroApi`: populated data comes through props, and specs pass `overrides`. Never reach `window.geniro` through a cast.
- Storybook is dev only and binds `127.0.0.1` explicitly: its default would serve the workspace over the LAN. `.storybook/preview.tsx` never sets `data-theme` itself and installs the `window.geniro` stub before any other import.
