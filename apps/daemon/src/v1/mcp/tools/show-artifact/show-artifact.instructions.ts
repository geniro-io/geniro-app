import { ARTIFACT_DESIGN_GUIDANCE } from '../../../agents/utils/artifact-design';
import {
  MAX_ARTIFACT_IMAGE_BYTES,
  MAX_ARTIFACT_PAGE_IMAGE_BYTES,
  MAX_ARTIFACT_PAGE_IMAGES,
  megabytes,
} from '../../../agents/utils/artifact-image-policy';
import {
  MAX_ARTIFACT_MEDIA_BYTES,
  MAX_ARTIFACT_PAGE_MEDIA,
  MAX_ARTIFACT_PAGE_MEDIA_BYTES,
} from '../../../agents/utils/artifact-media-policy';
import { ARTIFACT_LIBRARY_URLS } from '../../../agents/utils/artifact-runtime';

/**
 * The component catalog, the first block of the description: claude cuts an MCP
 * tool's description after 4096 characters in classic mode
 * (`execute.instructions.ts`), so every tag and how it is written comes before
 * anything else, one line each.
 */
const FOLDER_SHOWN = '(shows it in Finder)';

export const SHOW_ARTIFACT_CATALOG =
  'Publish a PAGE you have written — one HTML document this app shows beside the conversation and ' +
  'opens full-screen. Build it ONLY from the Geniro components below: they lay the page out on a ' +
  '360px phone and on a desktop, in both themes, with no CSS of your own. Free HTML, CSS and script go ' +
  'only inside <g-custom>. Markup outside the set is still published, but the receipt lists each place ' +
  'with its replacement: a receipt with warnings means the page is NOT finished — fix them.\n' +
  'COMPONENTS — write the tags straight into <body>; the page itself is the shell (no wrapper element, ' +
  'no <style>, no style= or class=). Text inside them is h1–h4, p, ul, ol, li, a, strong, b, em, i, ' +
  'code, kbd, br, hr, blockquote, span, small, sup, sub, mark. Put the page\'s language on <html lang="…">: the components\' own words (Copy, an empty table) follow it, English otherwise.\n' +
  '<g-header><h1>Title</h1><g-badge tone="warning">Status</g-badge><span>Version 3</span></g-header> — the page head: the first heading is the title, the rest a meta row.\n' +
  '<g-section><h2>Heading</h2><p>…</p></g-section> — one section of the page.\n' +
  '<g-stats><g-stat label="Open" value="42" delta="+3" tone="good|bad|neutral" note="…"></g-stat>…</g-stats> — headline figures, 2 per row on a phone, 4 on a desktop.\n' +
  '<g-table><table><thead>…</thead><tbody>…</tbody></table></g-table> — every table; when it does not fit, each row becomes a card. <g-table matrix> for a grid of values: it scrolls instead, first column pinned.\n' +
  '<g-grid cols="2|3|4"><g-card><h3>…</h3><g-badge>…</g-badge><p>…</p></g-card>…</g-grid> — cards side by side, stacked on a phone; a card nested in a card loses its frame.\n' +
  '<g-callout tone="info|success|warning|danger"><b>Title</b><p>…</p></g-callout> — a note that must not be missed.\n' +
  '<g-kv><dl><dt>Owner</dt><dd>…</dd></dl></g-kv> — label and value pairs.\n' +
  '<g-row><g-badge tone="success|warning|danger|info">Done</g-badge>…</g-row> — badges and short items in a row that wraps.\n' +
  '<g-steps><g-step state="done|now|todo" title="…">detail</g-step>…</g-steps> — numbered steps.\n' +
  '<g-details summary="…">…</g-details> — a folded section.\n' +
  '<g-tabs><g-tab label="…">…</g-tab>…</g-tabs> — tabs.\n' +
  '<g-board><g-column title="…"><g-item>…</g-item></g-column>…</g-board> — a kanban board.\n' +
  '<g-progress value="72" max="100" label="…" note="39 of 54"></g-progress> — a progress bar.\n' +
  '<g-chart height="240" label="…"><script type="application/json">{ECharts option}</script></g-chart> — a chart in the app theme.\n' +
  '<g-figure><img src="/tmp/shots/after.png" alt="…"><figcaption>…</figcaption></g-figure> — a picture, by its absolute path.\n' +
  '<g-code lang="ts">escaped text</g-code> — code, with a Copy button.\n' +
  '<g-compare><g-option title="…" pick><dl><dt>Risk</dt><dd>low</dd></dl></g-option>…</g-compare> — options side by side; pick marks the recommended one.\n' +
  '<g-choice name="key" label="…"><option value="A">…</option>…</g-choice> (multiple for several) and <g-field name="key" label="…" type="text|textarea|number"></g-field> — what the user picks or types, kept for artifact_answers.\n' +
  `<g-button href="…">…</g-button> or <g-button open="/absolute/folder">…</g-button> ${FOLDER_SHOWN}; variant="secondary".\n` +
  '<g-media><video controls src="/tmp/demo.mp4"></video></g-media> — audio or video, by absolute path.\n' +
  '<g-diagram>flowchart LR; a --> b</g-diagram> — a Mermaid diagram.\n' +
  '<g-custom label="…">any HTML with its own <style> and <script></g-custom> — ONLY for what no component expresses; it never widens the page and scrolls inside.\n';

/**
 * What a model reads about `show_artifact`.
 *
 * TWIN PARSER: the tags, tokens, `g-*` classes and Tailwind colours this
 * description names are defined in `agents/utils/artifact-components.ts`
 * (ARTIFACT_COMPONENT_TAGS) and `agents/utils/artifact-runtime.ts`
 * (ARTIFACT_TOKEN_NAMES, ARTIFACT_KIT_STYLE, ARTIFACT_TAILWIND_THEME) and handed
 * over by the renderer's `THEME_TOKENS`; the description audit in
 * mcp-server.service.spec.ts fails on a name nothing defines.
 *
 * `inTeamRun` adds what only holds in a team run: a page reaches the
 * user from whichever agent publishes it, and its id is the RUN's.
 */
export function showArtifactInstructions(
  inTeamRun: boolean,
  shareOffered: boolean,
  away = false,
): string {
  return (
    (away
      ? SHOW_ARTIFACT_CATALOG.replace(
          FOLDER_SHOWN,
          "(copies the folder's path)",
        )
      : SHOW_ARTIFACT_CATALOG) +
    '\n' +
    'Use it when the answer is a THING TO LOOK AT rather than something to read in order: a plan laid ' +
    'out as phases with their dependencies, a report with figures and tables, an acceptance check, a ' +
    'comparison, a board. ' +
    'Do NOT use it for an answer that reads fine as prose — a paragraph, a list, a short table all ' +
    'render in this transcript already, and putting them behind a click makes them harder to read, not ' +
    'easier. ' +
    'Do NOT use it in place of the tools that already draw one shape well: several readings of one ' +
    'measure is show_chart, a few headline figures is show_metrics, options judged against criteria is ' +
    'show_comparison, a set of pictures on disk or the web is show_gallery, and a plan you want APPROVED before ' +
    'you start is propose_plan — that one blocks on the user, this one does not ask them anything. ' +
    'Reach for this when what you need is a layout none of those can express. ' +
    ARTIFACT_DESIGN_GUIDANCE +
    '\n\n' +
    'PICTURES on this machine go in by their absolute path inside <g-figure> — the app ' +
    'copies each one into the page when you publish it, so the picture survives a restart and a revision, ' +
    'and the HTML stays small. PREFER that to a data: URI, which sits inside the HTML and counts against its ' +
    'size limit. ' +
    'Only <img src> is copied (a path anywhere else on the page does not load), and a click on a picture ' +
    'opens it in the app’s own viewer, so the page needs no click-to-enlarge viewer of its own. ' +
    'A local picture must be a png, jpeg, webp, gif or avif, judged by its contents rather than its name ' +
    `(an svg is refused), at most ${megabytes(MAX_ARTIFACT_IMAGE_BYTES)} MB each, ` +
    `${megabytes(MAX_ARTIFACT_PAGE_IMAGE_BYTES)} MB in all (a picture counts each time the page ` +
    `shows it) and ${MAX_ARTIFACT_PAGE_IMAGES} different pictures per page. A local picture must lie under /tmp, ` +
    'the system temp folder or this run’s project ' +
    'folder. A picture that breaks any of that REFUSES the whole page, with the reason, rather than showing ' +
    'a broken one. Remote pictures do not load. Close every tag: a page that ends inside a tag, or nests tags more than 512 deep, is refused. ' +
    'An <img> a script writes into the page, or one inside a style or a comment, is text, not a picture: its ' +
    'path is never opened or copied, so put every picture in the markup as <img src>. ' +
    'AUDIO and VIDEO on this machine go in the same way, by absolute path in <audio controls src="…">, ' +
    '<video controls src="…"> or a <source src="…"> inside either, inside <g-media>, from the same folders: the app copies ' +
    'each file into the page and streams it from there. An mp3, aac, m4a, mp4, mov, wav, ogg, flac or webm, ' +
    `judged by its contents, at most ${megabytes(MAX_ARTIFACT_MEDIA_BYTES)} MB each, ` +
    `${megabytes(MAX_ARTIFACT_PAGE_MEDIA_BYTES)} MB and ${MAX_ARTIFACT_PAGE_MEDIA} files per page; a file that ` +
    'breaks any of that refuses the page. They play in this app only — a saved or shared copy of the page ' +
    'has no audio or video. ' +
    (away
      ? 'FOLDER BUTTONS: <g-button open="/absolute/path"> (no ~) copies that path when the user clicks ' +
        'it: the folder is on this server, not on their Mac, so nothing is opened. '
      : 'FOLDER BUTTONS: <g-button open="/absolute/path"> (no ~) shows that path in Finder when ' +
        'the user clicks it — a plain folder opens; a file, an app or a folder whose name has a dot extension ' +
        'is selected in its folder instead, never opened or launched. It works on the user’s own click only, ' +
        'on this Mac only, and a path that is not there tells the user so under the page. ') +
    'ANSWERS the user picks on the page are KEPT, so you can read them later with artifact_answers instead ' +
    'of asking the user to copy them into the chat — never add a "copy for chat" button. <g-choice> saves ' +
    'the value picked (a list with multiple), <g-field> what was typed, and <g-button name="key" value="…"> ' +
    'its value when pressed; each is saved as the user changes it and put back when the page opens again, ' +
    'in every version of it. ' +
    'LIBRARIES: <g-chart> draws with ECharts and <g-diagram> with Mermaid, and <g-code> highlights its ' +
    'language, each loading its pinned build from a public CDN by itself. Inside <g-custom>, a plain ' +
    '<script src> in <head> loads these exact pinned URLs: ' +
    `ECharts ${ARTIFACT_LIBRARY_URLS.echarts} — draw a chart ` +
    "with `geniro.chart('#el', option)` (the element needs a height), which applies the app's palette, " +
    'follows theme switches and resizes with its element; ' +
    'Chart.js https://cdnjs.cloudflare.com/ajax/libs/Chart.js/4.5.1/chart.umd.min.js (themed ' +
    'automatically); ' +
    `Mermaid ${ARTIFACT_LIBRARY_URLS.mermaid}; ` +
    'Lucide icons https://cdn.jsdelivr.net/npm/lucide@1.52.0/dist/umd/lucide.min.js — ' +
    '<i data-lucide="check"></i>, drawn on load (call geniro.icons() after adding more), which works in ' +
    'components too; ' +
    'SortableJS https://cdnjs.cloudflare.com/ajax/libs/Sortable/1.15.7/Sortable.min.js for drag and drop; ' +
    `highlight.js ${ARTIFACT_LIBRARY_URLS.hljs}; ` +
    'Tailwind https://cdn.jsdelivr.net/npm/@tailwindcss/browser@4.3.3/dist/index.global.js — its ' +
    'colours bg-surface, text-fg, text-muted, border-border, bg-subtle, text-primary, text-success, ' +
    "text-danger and text-chart-1…5 are the app theme (CSS you put in Tailwind's @layer base ranks " +
    "below geniro's base styles; write those rules unlayered); " +
    'Preact + htm https://cdn.jsdelivr.net/npm/htm@3.1.1/preact/standalone.umd.js (global htmPreact: ' +
    'html, render, useState) for stateful UI without a build step. ' +
    'A complex React, Radix or shadcn/ui interface is bundled — all JavaScript, CSS and assets in this one ' +
    'document — and goes inside <g-custom>; JSX, bare package imports, separate local files and lazy ' +
    'chunks do not run here. ' +
    'Other packages from cdnjs, cdn.jsdelivr.net/npm or unpkg load too. ' +
    'Everything else is blocked without an error: the page has no network of its own, so fetch(), XHR ' +
    'and WebSockets silently fail — put the data in the page. ' +
    'HOUSE STYLE: the app applies it to every page but a prototype, over any CSS the page writes outside ' +
    '<g-custom> — its font on all text (its monospace on code), its ground behind the page (transparent in ' +
    'the app, the theme background in a saved or shared copy), its text colour, body text at 14px and one ' +
    'size, weight and line height for each heading h1–h4. A look the brief names ("editorial", "paper", ' +
    '"journal") shapes the composition only, never the house style. Inside <g-custom>, colour from the ' +
    'theme tokens: --geniro-fg, --geniro-muted, --geniro-bg, --geniro-surface, --geniro-subtle, ' +
    '--geniro-border, --geniro-primary, --geniro-primary-fg, --geniro-success, --geniro-warning, ' +
    '--geniro-danger, --geniro-chart-1…5 (series colours, in order), --geniro-radius, --geniro-font ' +
    'and --geniro-font-mono, each with a fallback (`var(--geniro-fg, #111)`), follow the host appearance ' +
    'with geniro.theme().dark and the window event geniro:theme, and keep both appearances legible. ' +
    'PREVIEW before you publish a page with <g-custom> or colours of its own, and after changing them: ' +
    'preview: true draws it as the user will see it, in both themes, publishes nothing, and names the ' +
    'unreadable texts it can measure — a white panel under the dark theme’s inherited light text is the usual one. ' +
    'Only a page of kind prototype — a mockup of another product’s interface, written inside <g-custom> — ' +
    'keeps a palette, surfaces and typography of its own. ' +
    'To REVISE a page you already published, call this again with the SAME artifact_id — it replaces ' +
    'the page in place as a new version rather than adding a second one, which is how a plan stays ' +
    'current while you work. A different id, or none, makes a new page. ' +
    'For a SMALL change — a figure, a row, a status, a paragraph, a warning the receipt listed — send edits ' +
    'instead of html: exact-text replacements against the HTML you last published, with base_version set ' +
    'to the version the last receipt named, so you never resend the whole page. Send html when you rewrite ' +
    'most of it. Edits against a version that is no longer the latest are refused; the refusal names the latest. ' +
    "Name the page's kind — plan, report, acceptance, review, comparison, prototype or other — so " +
    "the user's cards can say what it is; prototype only for a mockup of another product's interface, " +
    'the one kind the house style leaves alone. ' +
    'Call it ONCE per page, and do not also write the content out as text: the user sees the page, so ' +
    'restating it shows the same thing twice. Say what it SHOWS, and what you want them to notice. ' +
    'When you then ask the user a question whose answer depends on the page, pass its artifact_id in ask_user_question’s artifacts ' +
    'where you have that tool: a question card shows only the pages passed there, never one by itself. ' +
    (inTeamRun ? `${TEAM_RUN_PAGES} ` : '') +
    (shareOffered ? `${SHARING} ` : '') +
    'The result is a short receipt naming the artifact_id and version, never the document. When it opens ' +
    'with warnings, each names a line, the tag and the component to write instead, and the ones still open ' +
    'from the version before are named again: the page is unfinished until none is left.'
  );
}

const TEAM_RUN_PAGES =
  'In this team run a page reaches the user’s chat WHICHEVER agent of the run publishes it: one ' +
  'you publish while answering another agent’s call is shown to the user directly, and that call’s ' +
  'result names its artifact_id, title and version to your caller. So the agent that holds the ' +
  'content publishes the page itself — never hand the HTML to your caller to publish for you. ' +
  'Ids belong to the whole run: publishing an artifact_id any agent of this run already used revises ' +
  'that one page, across calls and thread continuations, instead of adding a second.';

const SHARING =
  'SHARING: with share: true the page is also encrypted on this machine and uploaded to the place the ' +
  'user set up, and the receipt carries "Shared link: <url>" — a link anyone holding it can open, so ' +
  'put it only where the user asked for it (a pull request, a message they named), never in a file ' +
  'committed to a repository. Share only when asked to. When the receipt says "Not shared", say so ' +
  'and why; never invent a link. When it says "Not shared yet" the user was asked to sign in: do not ' +
  'retry — a message with "Shared link: <url>" (or why it failed) starts your next turn once they have.';
