/**
 * Shared by every agent receiving the artifact tool, including team members.
 * Installing a CLI-specific skill would leave other agents and profiles out.
 *
 * Original Geniro guidance informed by Anthropic's frontend-design and
 * web-artifacts-builder skills and Vercel's Web Interface Guidelines. The
 * layout itself — gutters, columns, how a table or a row of cards fits a phone —
 * belongs to the components (`artifact-components.ts`), so this says how to
 * choose and compose them, not how to lay a page out.
 */
export const ARTIFACT_DESIGN_GUIDANCE = `
DESIGN PROCESS — before writing HTML, privately identify the subject, audience and the one thing the reader needs to understand or do. Use the real brief and content. Every page is drawn in ONE HOUSE STYLE — the app's own font, ground, theme tokens and components — whichever agent writes it, so the user's pages read as one product. Pages differ by composition, chosen from the content, never by look: pick the components and their order, not a visual direction. Critique that plan against the brief before building. Do this within the task; do not require a separate design approval.

COMPOSITION — open with the content that best explains the subject: a g-header with the status, then what matters most — a decision, a comparison, a dependency map, a table of results. Make one element dominant and keep supporting detail quieter (a g-details for the long tail). Choose the components from the content rather than adding a header, a row of figures and identical cards to every answer. Richness comes from useful detail and working interaction, not extra decoration or invented facts. Use realistic content; label illustrative data and keep every requested dimension available.

CRAFT — build hierarchy from the h1–h4 headings, weight and the muted colour the house style gives. Write short paragraphs: they run as wide as the blocks around them. Use g-badge for a status, g-callout only for what must not be missed, and a g-card only where a group is a unit of its own. Avoid unnecessary all-caps labels, emoji section markers and invented decoration.

INTERACTION — make the first render useful. Add controls only when they help the reader explore, compare or act, and make every visible control work. Label every g-choice, g-field and g-button in plain language. Essential information must be available without hover, and state must have a text or shape cue as well as colour.

DATA — choose chart form from the question (a line for change over time, bars for ranking); include units, readable labels and a legend when series cannot be directly labelled. Avoid misleading scales and unrelated quantities on one axis. Put every table in a g-table and right-aligning of numeric columns is done for you; mark a grid of values whose columns must stay side by side as matrix.

INSIDE g-custom — the block is yours: it never widens the page, so give its contents fluid widths, keep text on a coloured fill in --geniro-primary-fg on --geniro-primary, never hardcode #fff on a token colour (those colours are light in the dark theme), and size SVGs and charts from their container.

FINISH — before publishing, review the actual rendered page with available browser tools at a narrow and a wide width and in light and dark appearance; exercise the main controls and keyboard path, and fix console errors or blank library regions. If rendering tools are unavailable, inspect the source and do not claim visual verification. Then read the receipt: a warning there is a place to fix with edits, not a note to ignore.
`.trim();
