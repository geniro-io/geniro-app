# The Geniro redesign: decisions, mock pages and references

This folder is the design the owner approved, screen by screen, and the only source the implementation is built from. The implementation must not differ from it: nothing here is a suggestion.

## What is here

| Path              | What it is                                                                                                                                                                                                                 |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `spec.md`         | Every step's findings and decisions, the owner's four rules, the design-system sheet, the plan, the part-0 implementation log and the resolved open questions                                                              |
| `references.md`   | Every reference screenshot, labelled final or partial, with what it shows and, for a partial one, which element was later replaced and where its final drawing is                                                          |
| `shots/step-<n>/` | The reference screenshots (252). Rejected and alternative drawings are not kept here                                                                                                                                       |
| `step-<n>-*.html` | The mock pages the owner decided on, as shown. Open one in a browser (it loads Inter and the Lucide icons from their CDNs); the theme switch and the notes of each step are on the page. Their CSS carries the exact sizes |
| `build/`          | The generators and style sheets the mock pages were made with, for the exact CSS values                                                                                                                                    |
| `assets/`         | The logo the mock pages use                                                                                                                                                                                                |

## What wins when two sources disagree

1. `spec.md` → "Open questions resolved", then the latest step that decides the point (a later step overrides an earlier drawing; the spec says "rejected" or "redrawn").
2. `references.md`: a **final** image, and a **partial** image except its named element.
3. The mock page's CSS, for a size or a spacing the image leaves unclear.
4. The board card of the part, which restates all of the above for one part.

Colour never comes from an image or a mock's hex: it comes from the theme tokens by meaning (`.claude/rules/renderer-design-system.md` → Colours). The typeface is the system font; the mocks are drawn in Inter at the same sizes.

## The owner's four rules

1. A coloured accent never follows a rounded corner: "needs you" is a short straight bar or a dot.
2. Everything is smooth and nothing jumps: space for what appears later is reserved (but for the Inbox stack on the chat list), transitions take 120–220 ms, hover and press change tone only.
3. Things that differ in kind differ in colour too, not by icon alone.
4. Whatever stands in one row stands on one line: text, icon, state and button share one centre line.

## Building a part exactly

1. Read the part's card, its lines of `spec.md` and its rows of `references.md`. List the reference images of the part before writing code.
2. Take geometry, order of elements, copy and states from the reference image and the mock page's CSS. Compose from the shared components; build no second copy of one.
3. For EVERY reference image of the part, reproduce the same view on a stand: the same theme, the same viewport width (desktop 1280, tablet 834, phone 390) and the same state, with data that fills the screen as the mock does. Save the stand screenshot.
4. Put each stand screenshot beside its reference, in the pull request and in the card's report. Compare them yourself first, element by element: position, size, spacing, radius, weight, order, wording, state, colour by meaning.
5. Every difference is either fixed or written down for the owner with its reason (the app has no such data, a rule of the repository forbids it, the reference itself is partial there). No difference ships unnamed, and the owner accepts the part on that comparison.
6. Run `node scripts/stand/cdp.mjs <launch id> align` on each screen at desktop and phone width: no findings.

A reference that shows something the app cannot do is not skipped silently and not improvised: say so before building it.

## Parts and cards

| Part                                                      | Card                     |
| --------------------------------------------------------- | ------------------------ |
| 0 Foundation: tokens and base primitives                  | done (pull request #738) |
| Design system: shared components and rules, before part 1 | GEN-428                  |
| 1 Frame                                                   | GEN-420                  |
| 2 Chats                                                   | GEN-421                  |
| 3 Command center                                          | GEN-422                  |
| 4 Teams, Tasks, Projects                                  | GEN-423                  |
| 5 Knowledge and Stats                                     | GEN-424                  |
| 6 Settings                                                | GEN-425                  |
| 7 Service screens and the README screenshots              | GEN-426                  |

The folder is removed once the last part has shipped and the README screenshots are re-shot.
