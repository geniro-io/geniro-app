import { themeVar } from './artifact-runtime';

/**
 * The components a page of the new format is built from, each a custom element
 * the agent writes as a tag. Styled by {@link ARTIFACT_COMPONENT_STYLE}, upgraded
 * by the page runtime's component pass (`artifact-runtime.ts`) where they need
 * behaviour, and the list the publish-time check (`artifact-markup-check.ts`)
 * and the description audit read.
 */
export const ARTIFACT_COMPONENT_TAGS = [
  'g-header',
  'g-section',
  'g-stats',
  'g-stat',
  'g-table',
  'g-grid',
  'g-card',
  'g-callout',
  'g-kv',
  'g-badge',
  'g-row',
  'g-steps',
  'g-step',
  'g-details',
  'g-tabs',
  'g-tab',
  'g-board',
  'g-column',
  'g-item',
  'g-progress',
  'g-chart',
  'g-figure',
  'g-code',
  'g-compare',
  'g-option',
  'g-choice',
  'g-field',
  'g-button',
  'g-media',
  'g-diagram',
  'g-custom',
] as const;

export type ArtifactComponentTag = (typeof ARTIFACT_COMPONENT_TAGS)[number];

const fg = themeVar('fg');
const muted = themeVar('muted');
const bg = themeVar('bg');
const surface = themeVar('surface');
const subtle = themeVar('subtle');
const border = themeVar('border');
const primary = themeVar('primary');
const primaryFg = themeVar('primary-fg');
const success = themeVar('success');
const warning = themeVar('warning');
const danger = themeVar('danger');
const info = themeVar('chart-3');
const radius = themeVar('radius');
const mono = themeVar('font-mono');

const TONES: [string, string][] = [
  ['success', success],
  ['warning', warning],
  ['danger', danger],
  ['info', info],
];

const tint = (colour: string): string =>
  `color-mix(in srgb, ${colour} 16%, transparent)`;

/**
 * The page shell and every component's look, in the kit's layer `geniro`
 * beside `ARTIFACT_KIT_STYLE`, for a version of the new format only.
 *
 * Every selector is `:where()`, so a `g-custom` block's own scoped rules win
 * over a component used inside it. Every colour, radius and tint reads a
 * `--geniro-` token through `themeVar`, with its fallback: the house palette
 * never rewrites this sheet (it skips `data-geniro` sheets) and a token it
 * breaks on the root still yields the fallback.
 *
 * Geniro owns the side gutter here — 16px below 640px of page width, 24px from
 * it — and the one column, at most 1040px, that text fills as the boxes do. Each
 * component lays itself out by the width of the box around it (container queries
 * against the page, a section, a card, a tab, a board column or an option), so a
 * card in a narrow column reads like a phone.
 */
export const ARTIFACT_COMPONENT_STYLE = `
:where(body) { container: g-page / inline-size; max-width: 1040px; padding: 16px; overflow-wrap: break-word; }
@media (min-width: 640px) { :where(body) { padding: 24px; } }
:where(body) > :where(*) { margin-block: 0; }
:where(body) > :where(* + *) { margin-top: 20px; }
:where(body) > :where(* + g-section) { margin-top: 32px; }
:where(g-header) { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 10px; min-width: 0; padding-bottom: 14px; border-bottom: 1px solid ${border}; font-size: 13px; color: ${muted}; overflow-wrap: anywhere; }
:where(g-header) > :where(h1, h2, p) { flex: 1 0 100%; min-width: 0; margin: 0; }
:where(g-header) > :where(h1, h2) { color: ${fg}; text-wrap: balance; overflow-wrap: break-word; }
:where(g-header) > :where(p) { font-size: 14px; }
:where(g-section, g-tab) { display: block; min-width: 0; container-type: inline-size; }
:where(g-section, g-tab, g-card, g-callout, g-option, [data-g="body"]) > :where(*) { margin-block: 0; }
:where(g-section, g-tab) > :where(* + *) { margin-top: 12px; }
:where(g-stats) { display: grid; gap: 8px; grid-template-columns: repeat(2, minmax(0, 1fr)); min-width: 0; }
:where(g-stats) > :where(g-stat:only-child) { grid-column: 1 / -1; }
@container (min-width: 640px) {
  :where(g-stats) { grid-template-columns: repeat(4, minmax(0, 1fr)); }
  :where(g-stats:has(> :last-child:nth-child(3))) { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  :where(g-stats:has(> :last-child:nth-child(2))) { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
:where(g-stat) { display: flex; flex-direction: column; gap: 2px; min-width: 0; padding: 10px 12px; background: ${surface}; border: 1px solid ${border}; border-radius: ${radius}; }
:where(g-stat [data-g="label"]) { font-size: 12px; color: ${muted}; overflow-wrap: break-word; }
:where(g-stat [data-g="value"]) { font-size: 22px; font-weight: 600; line-height: 1.25; font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
:where(g-stat[data-g-long] [data-g="value"]) { font-size: 16px; }
:where(g-stat [data-g="delta"], g-stat [data-g="note"]) { font-size: 12px; color: ${muted}; font-variant-numeric: tabular-nums; }
:where(g-stat[tone="good"] [data-g="delta"]) { color: ${success}; }
:where(g-stat[tone="bad"] [data-g="delta"]) { color: ${danger}; }
:where(g-table) { display: block; min-width: 0; max-width: 100%; container-type: inline-size; }
:where(g-table:not([data-g-ready])) { overflow-x: auto; }
:where(g-table [data-g="scroll"]) { overflow-x: auto; }
:where(g-table table) { width: 100%; border-collapse: collapse; font-size: 14px; }
:where(g-table th) { text-align: left; font-size: 12px; font-weight: 500; color: ${muted}; padding: 8px 10px; border-top: 0; border-bottom: 1px solid ${border}; vertical-align: bottom; }
:where(g-table td) { padding: 8px 10px; border-top: 0; border-bottom: 1px solid ${border}; vertical-align: top; }
:where(g-table tbody tr:last-child td) { border-bottom: 0; }
:where(g-table [data-g-num]) { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
:where(g-table [data-g="note"], g-table [data-g="cue"]) { margin-top: 6px; font-size: 12px; color: ${muted}; }
:where(g-table[data-g-mode="cards"]) :where(table, tbody) { display: block; width: auto; }
:where(g-table[data-g-mode="cards"]) :where(thead) { display: none; }
:where(g-table[data-g-mode="cards"]) :where(tr) { display: block; margin: 0 0 8px; padding: 10px 12px; background: ${surface}; border: 1px solid ${border}; border-radius: ${radius}; }
:where(g-table[data-g-mode="cards"]) :where(tr:last-child) { margin-bottom: 0; }
:where(g-table[data-g-mode="cards"]) :where(td) { display: grid; grid-template-columns: minmax(40%, 1fr) minmax(0, auto); align-items: baseline; gap: 12px; padding: 3px 0; border: 0; text-align: right; white-space: normal; overflow-wrap: anywhere; }
:where(g-table[data-g-mode="cards"]) :where(td)::before { content: attr(data-g-label); font-size: 13px; color: ${muted}; text-align: left; overflow-wrap: break-word; }
:where(g-table[data-g-mode="cards"]) :where(td[data-g-key]) { display: block; margin: 0 0 4px; padding: 0 0 6px; font-weight: 600; text-align: left; border-bottom: 1px solid ${border}; }
:where(g-table[data-g-mode="cards"]) :where(td[data-g-key])::before { content: none; }
:where(g-card g-table[data-g-mode="cards"]) :where(tr) { margin: 0; padding: 10px 0; background: none; border: 0; border-bottom: 1px solid ${border}; border-radius: 0; }
:where(g-card g-table[data-g-mode="cards"]) :where(tr:last-child) { border-bottom: 0; }
:where(g-table[data-g-empty][data-g-mode="cards"]) :where(thead) { display: block; }
:where(g-table[data-g-empty][data-g-mode="cards"]) :where(thead tr) { display: flex; flex-wrap: wrap; gap: 4px 6px; margin: 0 0 4px; padding: 0; background: none; border: 0; }
:where(g-table[data-g-empty][data-g-mode="cards"]) :where(th) { display: block; padding: 0 8px; line-height: 22px; border: 1px solid ${border}; border-radius: 999px; white-space: normal; overflow-wrap: anywhere; }
:where(g-table[data-g-mode="scroll"] [data-g="scroll"]) { -webkit-mask-image: linear-gradient(90deg, #000 calc(100% - 28px), transparent); mask-image: linear-gradient(90deg, #000 calc(100% - 28px), transparent); }
:where(g-table[data-g-mode="scroll"][data-g-end] [data-g="scroll"], g-table[data-g-mode="scroll"] [data-g="scroll"]:focus-visible) { -webkit-mask-image: none; mask-image: none; }
:where(g-table[data-g-mode="scroll"]) :where(th, td) { white-space: nowrap; }
:where(g-table[data-g-mode="scroll"]) :where(tr > :first-child) { position: sticky; left: 0; z-index: 1; background: ${bg}; }
:where(g-card g-table[data-g-mode="scroll"]) :where(tr > :first-child) { background: ${surface}; }
:where(g-table[data-g-mode="scroll"][data-g-wrap]) :where(tr > :first-child) { width: 40cqi; min-width: 40cqi; max-width: 40cqi; white-space: normal; overflow-wrap: anywhere; }
:where(g-grid) { display: grid; gap: 12px; grid-template-columns: minmax(0, 1fr); min-width: 0; }
@container (min-width: 560px) { :where(g-grid:not([cols="1"])) { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@container (min-width: 820px) {
  :where(g-grid[cols="3"]) { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  :where(g-grid[cols="4"]) { grid-template-columns: repeat(4, minmax(0, 1fr)); }
}
:where(g-card) { display: block; min-width: 0; padding: 12px; background: ${surface}; border: 1px solid ${border}; border-radius: ${radius}; container-type: inline-size; overflow-wrap: break-word; }
@container (min-width: 480px) { :where(g-card) { padding: 16px; } }
:where(g-card) > :where(* + *) { margin-top: 8px; }
:where(g-card g-card) { padding: 0; background: none; border: 0; border-radius: 0; }
:where(g-callout) { display: block; min-width: 0; padding: 10px 12px; background: ${surface}; border: 1px solid ${border}; border-left: 3px solid ${info}; border-radius: ${radius}; overflow-wrap: break-word; }
${TONES.map(([tone, colour]) => `:where(g-callout[tone="${tone}"]) { border-left-color: ${colour}; }`).join('\n')}
:where(g-callout:empty) { display: none; }
:where(g-callout) > :where(* + *) { margin-top: 4px; }
:where(g-callout > :is(b, strong):first-child) { display: block; margin-bottom: 2px; }
:where(g-kv) { display: block; min-width: 0; }
:where(g-kv) > :where(dl) { display: grid; grid-template-columns: fit-content(40%) minmax(0, 1fr); gap: 6px 16px; margin: 0; }
:where(g-kv dt) { color: ${muted}; font-weight: 400; overflow-wrap: break-word; }
:where(g-kv dd) { margin: 0; min-width: 0; overflow-wrap: break-word; }
@container (max-width: 440px) {
  :where(g-kv) > :where(dl) { grid-template-columns: minmax(0, 1fr); gap: 0; }
  :where(g-kv dt) { margin-top: 10px; font-size: 12px; }
  :where(g-kv dt:first-child) { margin-top: 0; }
}
:where(g-badge) { display: inline-block; vertical-align: middle; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; padding: 0 8px; border-radius: 999px; font-size: 12px; font-weight: 500; line-height: 22px; background: ${subtle}; color: ${muted}; }
${TONES.map(([tone, colour]) => `:where(g-badge[tone="${tone}"]) { background: ${tint(colour)}; color: ${colour}; }`).join('\n')}
:where(g-row) { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 8px; min-width: 0; }
:where(g-steps) { display: flex; flex-direction: column; gap: 14px; min-width: 0; }
:where(g-step) { display: grid; grid-template-columns: 24px minmax(0, 1fr); gap: 10px; align-items: baseline; }
:where(g-step [data-g="mark"]) { position: relative; top: -1px; display: inline-grid; place-items: center; width: 24px; height: 24px; border-radius: 999px; background: ${subtle}; color: ${fg}; font-size: 12px; font-weight: 600; font-variant-numeric: tabular-nums; }
:where(g-step[state="done"] [data-g="mark"]) { background: ${success}; color: ${bg}; }
:where(g-step[state="now"] [data-g="mark"]) { background: ${primary}; color: ${primaryFg}; }
:where(g-step [data-g="body"]) { min-width: 0; }
:where(g-step [data-g="title"]) { display: block; font-weight: 600; overflow-wrap: break-word; }
:where(g-step [data-g="detail"]) { font-size: 13px; color: ${muted}; }
:where(g-details) { display: block; min-width: 0; }
:where(g-details > details) { background: ${surface}; border: 1px solid ${border}; border-radius: ${radius}; }
:where(g-details > details > summary) { padding: 10px 12px; font-weight: 600; overflow-wrap: break-word; }
:where(g-details [data-g="body"]) { padding: 0 12px 12px; container-type: inline-size; }
:where(g-details [data-g="body"]) > :where(* + *) { margin-top: 8px; }
:where(g-tabs) { display: block; min-width: 0; }
:where(g-tabs [data-g="tablist"]) { display: flex; gap: 2px; overflow-x: auto; scrollbar-width: none; border-bottom: 1px solid ${border}; }
:where(g-tabs [data-g="tablist"])::-webkit-scrollbar { display: none; }
:where(g-tabs[data-g-over] [data-g="tablist"]) { -webkit-mask-image: linear-gradient(90deg, #000 80%, transparent); mask-image: linear-gradient(90deg, #000 80%, transparent); }
:where(g-tabs[data-g-over] [data-g="tablist"]:has(:focus-visible)) { -webkit-mask-image: none; mask-image: none; }
:where(g-tabs [role="tab"]) { flex: none; padding: 8px 10px; font: inherit; font-size: 14px; white-space: nowrap; color: ${muted}; background: none; border: 0; border-bottom: 2px solid transparent; border-radius: 0; cursor: pointer; }
:where(g-tabs [role="tab"][aria-selected="true"]) { color: ${fg}; border-bottom-color: ${primary}; }
:where(g-tabs [role="tab"]:focus-visible) { outline: 2px solid ${primary}; outline-offset: -2px; }
:where(g-tabs) > :where(g-tab) { padding-top: 10px; }
:where(g-board) { display: grid; gap: 10px; grid-template-columns: minmax(0, 1fr); min-width: 0; }
@container (min-width: 640px) { :where(g-board) { grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); } }
:where(g-column) { display: flex; flex-direction: column; gap: 6px; min-width: 0; padding: 8px; background: ${subtle}; border-radius: ${radius}; container-type: inline-size; }
:where(g-column [data-g="head"]) { display: flex; justify-content: space-between; gap: 8px; padding: 2px 2px 4px; font-size: 12px; font-weight: 600; color: ${muted}; }
:where(g-item) { display: block; min-width: 0; padding: 8px 10px; font-size: 14px; background: ${surface}; border: 1px solid ${border}; border-radius: calc(${radius} - 2px); overflow-wrap: break-word; }
:where(g-item) > :where(* + *) { margin-top: 6px; }
:where(g-column [data-g="empty"], g-table [data-g="note"]) { font-style: italic; }
:where(g-column [data-g="empty"]) { padding: 4px 2px; font-size: 13px; color: ${muted}; }
:where(g-progress) { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
:where(g-progress [data-g="label"]) { display: flex; justify-content: space-between; gap: 8px; font-size: 13px; }
:where(g-progress [data-g="label"] > :last-child) { color: ${muted}; font-variant-numeric: tabular-nums; white-space: nowrap; }
:where(g-progress [data-g="bar"]) { height: 8px; overflow: hidden; background: ${subtle}; border-radius: 999px; }
:where(g-progress [data-g="fill"]) { display: block; height: 100%; background: ${success}; }
${TONES.slice(1)
  .map(
    ([tone, colour]) =>
      `:where(g-progress[tone="${tone}"] [data-g="fill"]) { background: ${colour}; }`,
  )
  .join('\n')}
:where(g-chart) { display: block; min-width: 0; }
:where(g-chart [data-g="canvas"]) { width: 100%; }
:where(g-chart [data-g="state"], g-diagram [data-g="state"]) { display: flex; align-items: center; justify-content: center; box-sizing: border-box; padding: 12px; text-align: center; font-size: 13px; color: ${muted}; border: 1px dashed ${border}; border-radius: ${radius}; }
:where(g-figure) { display: block; min-width: 0; margin: 0; }
:where(g-figure img) { display: block; max-width: 100%; height: auto; border: 1px solid ${border}; border-radius: ${radius}; }
:where(g-figure figcaption) { margin-top: 6px; font-size: 13px; color: ${muted}; }
:where(g-code) { display: block; min-width: 0; }
:where(g-code:not([data-g-ready])) { overflow-x: auto; white-space: pre; font-family: ${mono}; font-size: 12px; }
:where(g-code pre) { margin: 0; padding: 10px 12px; overflow-x: auto; font-size: 12px; line-height: 1.55; background: ${subtle}; border-radius: ${radius}; }
:where(g-code[data-g-ready]) { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: start; background: ${subtle}; border-radius: ${radius}; }
:where(g-code [data-g="copy"]) { margin: 6px 6px 0 0; padding: 2px 8px; font: inherit; font-size: 12px; color: ${fg}; background: ${surface}; border: 1px solid ${border}; border-radius: calc(${radius} - 2px); cursor: pointer; }
:where(g-compare) { display: grid; gap: 10px; grid-template-columns: minmax(0, 1fr); min-width: 0; }
@container (min-width: 640px) { :where(g-compare) { grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); } }
:where(g-option) { display: block; min-width: 0; padding: 12px; background: ${surface}; border: 1px solid ${border}; border-radius: ${radius}; container-type: inline-size; overflow-wrap: break-word; }
:where(g-option[pick]) { border-color: ${success}; box-shadow: inset 0 0 0 1px ${success}; }
:where(g-option [data-g="title"]) { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 8px; margin-bottom: 6px; font-weight: 600; }
:where(g-option) > :where(* + *) { margin-top: 6px; }
:where(g-option dl) { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 4px 10px; margin: 0; font-size: 13px; }
:where(g-option dt) { color: ${muted}; }
:where(g-option dd) { margin: 0; text-align: right; }
:where(g-choice, g-field) { display: block; min-width: 0; }
:where(g-choice fieldset) { display: flex; flex-direction: column; gap: 6px; min-width: 0; margin: 0; padding: 0; border: 0; }
:where(g-choice legend, g-field [data-g="label"]) { display: block; margin-bottom: 6px; padding: 0; font-weight: 600; }
:where(g-choice [data-g="option"]) { display: flex; align-items: flex-start; gap: 10px; padding: 10px 12px; background: ${surface}; border: 1px solid ${border}; border-radius: ${radius}; cursor: pointer; overflow-wrap: break-word; }
:where(g-choice [data-g="option"]:has(input:checked)) { border-color: ${primary}; box-shadow: inset 0 0 0 1px ${primary}; }
:where(g-choice [data-g="option"] input) { flex: none; margin-top: 3px; }
:where(g-choice small) { display: block; color: ${muted}; }
:where(g-field) :where(input, textarea) { display: block; width: 100%; }
:where(g-field textarea) { min-height: 88px; resize: vertical; }
:where(g-button) { display: inline-block; max-width: 100%; vertical-align: middle; }
:where(g-button) > :where(a, button) { display: inline-flex; align-items: center; gap: 6px; max-width: 100%; min-height: 32px; padding: 6px 12px; font: inherit; font-size: 14px; font-weight: 500; text-decoration: none; color: ${primaryFg}; background: ${primary}; border: 1px solid transparent; border-radius: calc(${radius} - 2px); cursor: pointer; }
:where(g-button[variant="secondary"]) > :where(a, button) { color: ${fg}; background: ${surface}; border-color: ${border}; }
:where(g-button + g-button) { margin-inline-start: 8px; }
:where(g-button:has(+ g-button), g-button + g-button) { margin-block: 4px; }
:where(g-row > g-button) { margin: 0; }
:where(g-media) { display: block; min-width: 0; }
:where(g-media) :where(audio, video) { display: block; width: 100%; }
:where(g-media video) { border-radius: ${radius}; }
:where(g-diagram) { display: block; min-width: 0; overflow-x: auto; }
:where(g-diagram:not([data-g-ready])) { white-space: pre; font-family: ${mono}; font-size: 12px; color: ${muted}; }
:where(g-custom) { position: relative; display: block; min-width: 0; max-width: 100%; overflow: auto; contain: layout paint; padding: 12px; border: 1px dashed ${border}; border-radius: ${radius}; }
:where(g-custom [data-g="tag"]) { display: block; margin: -2px 0 8px; font-size: 11px; color: ${muted}; }
:where(g-details + g-details) { margin-top: 8px; }
:where(g-progress + g-progress) { margin-top: 10px; }
:where(${ARTIFACT_COMPONENT_TAGS.join(', ')})[hidden] { display: none !important; }
@media print {
  :where(g-tabs [data-g="tablist"], g-code [data-g="copy"]) { display: none !important; }
  :where(g-tabs > g-tab)[hidden] { display: block !important; }
  :where(g-tabs > g-tab)::before { content: attr(label); display: block; margin-bottom: 6px; font-weight: 600; }
  :where(g-table [data-g="scroll"]) { overflow: visible; -webkit-mask-image: none; mask-image: none; }
}
`.trim();
