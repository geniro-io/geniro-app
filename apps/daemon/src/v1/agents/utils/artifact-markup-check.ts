import { type DefaultTreeAdapterMap, parse } from 'parse5';

import type {
  ArtifactMarkupReport,
  ArtifactMarkupRule,
  ArtifactMarkupWarning,
} from '../chat.types';
import {
  ARTIFACT_COMPONENT_TAGS,
  type ArtifactComponentTag,
} from './artifact-components';
import { boundedTreeAdapter } from './artifact-html-images';

type Node = DefaultTreeAdapterMap['node'];
type Element = DefaultTreeAdapterMap['element'];

const COMPONENTS: ReadonlySet<string> = new Set(ARTIFACT_COMPONENT_TAGS);

/** Plain content allowed anywhere inside components. */
const PLAIN = new Set([
  'h1',
  'h2',
  'h3',
  'h4',
  'p',
  'ul',
  'ol',
  'li',
  'a',
  'strong',
  'b',
  'em',
  'i',
  'code',
  'kbd',
  'br',
  'hr',
  'blockquote',
  'span',
  'small',
  'sup',
  'sub',
  'mark',
]);

/** The document's own frame, which holds no content of its own. */
const FRAME = new Set(['html', 'head', 'body', 'title', 'meta', 'link']);

/** Elements allowed only inside the component that owns them. */
const OWNED: ReadonlyMap<string, ArtifactComponentTag[]> = new Map([
  ['table', ['g-table']],
  ['caption', ['g-table']],
  ['colgroup', ['g-table']],
  ['col', ['g-table']],
  ['thead', ['g-table']],
  ['tbody', ['g-table']],
  ['tfoot', ['g-table']],
  ['tr', ['g-table']],
  ['th', ['g-table']],
  ['td', ['g-table']],
  ['img', ['g-figure']],
  ['figcaption', ['g-figure']],
  ['audio', ['g-media']],
  ['video', ['g-media']],
  ['source', ['g-media']],
  ['track', ['g-media']],
  ['dl', ['g-kv', 'g-option']],
  ['dt', ['g-kv', 'g-option']],
  ['dd', ['g-kv', 'g-option']],
  ['option', ['g-choice']],
]);

/** A component that only means something inside another one. */
const PARENT: ReadonlyMap<string, ArtifactComponentTag> = new Map([
  ['g-stat', 'g-stats'],
  ['g-step', 'g-steps'],
  ['g-tab', 'g-tabs'],
  ['g-column', 'g-board'],
  ['g-item', 'g-column'],
  ['g-option', 'g-compare'],
]);

const LAYOUT = new Set([
  'div',
  'section',
  'main',
  'article',
  'aside',
  'nav',
  'header',
  'footer',
]);

const CONTROLS = new Set([
  'form',
  'button',
  'input',
  'select',
  'textarea',
  'label',
  'fieldset',
  'legend',
]);

const STYLE_REPLACEMENT =
  'remove it; spacing and colour come from the components — put a one-off look in <g-custom>';

/** Characters of the start tag a warning quotes. */
const SNIPPET_MAX = 90;

/**
 * The page's markup outside the component set, element by element, with the
 * line it starts on, its start tag and the component to write instead.
 *
 * Parsed with a spec-compliant HTML parser, so a tag inside a script, a comment
 * or an attribute is never mistaken for markup. A `<g-custom>` block is free:
 * it is counted, measured and not looked into. The check cannot see markup a
 * script builds, so every inline script outside a `<g-custom>` is itself a
 * warning. It refuses only a page nested past where a browser stops nesting
 * (`ARTIFACT_NESTING_TOO_DEEP`); every other page is published as written.
 */
export function checkArtifactMarkup(html: string): ArtifactMarkupReport {
  const document = parse(html, {
    treeAdapter: boundedTreeAdapter(),
    sourceCodeLocationInfo: true,
  });
  const warnings: ArtifactMarkupWarning[] = [];
  let customBlocks = 0;
  let customChars = 0;
  let bodyChars = html.length;

  const warn = (
    element: Element,
    rule: ArtifactMarkupRule,
    replacement: string,
    label?: string,
  ): void => {
    const location = element.sourceCodeLocation;
    if (!location) {
      return;
    }
    warnings.push({
      line: location.startLine,
      snippet: label ?? startTagOf(html, element),
      rule,
      replacement,
    });
  };

  const visit = (node: Node, ancestors: readonly string[]): void => {
    if (!('tagName' in node)) {
      for (const child of childrenOf(node)) {
        visit(child, ancestors);
      }
      return;
    }
    const element = node;
    const tag = element.tagName;
    if (tag === 'body' && element.sourceCodeLocation) {
      const { startOffset, endOffset } = element.sourceCodeLocation;
      bodyChars = Math.max(1, endOffset - startOffset);
    }
    if (tag === 'g-custom') {
      customBlocks += 1;
      const location = element.sourceCodeLocation;
      if (location) {
        customChars += location.endOffset - location.startOffset;
      }
      return;
    }
    const verdict = judge(element, ancestors);
    if (verdict !== null) {
      warn(element, verdict.rule, verdict.replacement, verdict.label);
    } else {
      const attribute = attributeProblem(element);
      if (attribute !== null) {
        warn(element, attribute.rule, attribute.replacement);
      }
    }
    if (
      tag === 'svg' ||
      tag === 'math' ||
      tag === 'script' ||
      tag === 'style'
    ) {
      return;
    }
    const inside =
      verdict !== null && OWNED.has(tag)
        ? [...ancestors, tag, ...(OWNED.get(tag) ?? [])]
        : [...ancestors, tag];
    for (const child of childrenOf(element)) {
      visit(child, inside);
    }
  };
  visit(document, []);

  return {
    warnings,
    customBlocks,
    customShare: Math.min(1, customChars / bodyChars),
  };
}

function childrenOf(node: Node): Node[] {
  if ('content' in node && node.content) {
    return [];
  }
  return 'childNodes' in node ? node.childNodes : [];
}

function attributeOf(element: Element, name: string): string | null {
  return (
    element.attrs.find((attribute) => attribute.name === name)?.value ?? null
  );
}

/** The element's start tag as the agent wrote it, on one line and cut short. */
function startTagOf(html: string, element: Element): string {
  const tag = element.sourceCodeLocation?.startTag;
  const text =
    tag === undefined
      ? `<${element.tagName}>`
      : html.slice(tag.startOffset, tag.endOffset);
  const line = text.replace(/\s+/g, ' ').trim();
  return line.length > SNIPPET_MAX
    ? `${line.slice(0, SNIPPET_MAX - 1)}…`
    : line;
}

interface Verdict {
  rule: ArtifactMarkupRule;
  replacement: string;
  label?: string;
}

/** Why this element is outside the set, or null when the set allows it here. */
function judge(element: Element, ancestors: readonly string[]): Verdict | null {
  const tag = element.tagName;
  const within = (owners: readonly string[]): boolean =>
    owners.some((owner) => ancestors.includes(owner));
  if (tag.startsWith('g-')) {
    if (!COMPONENTS.has(tag)) {
      const near = nearestComponent(tag);
      return {
        rule: 'unknown-component',
        replacement: near
          ? `not a component — did you mean <${near}>?`
          : 'not a component — use one from the catalog at the top of the show_artifact description',
      };
    }
    const parent = PARENT.get(tag);
    if (parent !== undefined && ancestors[ancestors.length - 1] !== parent) {
      return {
        rule: 'misplaced-component',
        replacement: `put it directly inside <${parent}>`,
      };
    }
    return null;
  }
  if (PLAIN.has(tag)) {
    return null;
  }
  if (tag === 'style') {
    const length = element.childNodes
      .map((child) => ('value' in child ? child.value : ''))
      .join('').length;
    return {
      rule: 'style-element',
      replacement: STYLE_REPLACEMENT,
      label: `<style> (${length} chars)`,
    };
  }
  if (tag === 'link') {
    const rel = (attributeOf(element, 'rel') ?? '').toLowerCase();
    return /\bstylesheet\b/.test(rel)
      ? { rule: 'stylesheet-link', replacement: STYLE_REPLACEMENT }
      : null;
  }
  if (FRAME.has(tag)) {
    return null;
  }
  if (tag === 'script') {
    if (attributeOf(element, 'src') !== null) {
      return null;
    }
    const json = /json/i.test(attributeOf(element, 'type') ?? '');
    if (json && ancestors[ancestors.length - 1] === 'g-chart') {
      return null;
    }
    return {
      rule: 'inline-script',
      replacement:
        'the check cannot see what a script builds — use the components, or move the script and what it draws into <g-custom>',
      label: `<script> (${scriptLength(element)} chars)`,
    };
  }
  const owners = OWNED.get(tag);
  if (owners !== undefined) {
    if (within(owners)) {
      return null;
    }
    return ownedReplacement(tag);
  }
  if (LAYOUT.has(tag)) {
    return {
      rule: 'layout-container',
      replacement: layoutReplacement(element),
    };
  }
  if (tag === 'svg') {
    return {
      rule: 'drawing',
      replacement:
        '<g-diagram> for a diagram, <g-chart> for a chart, else put the drawing in <g-custom>',
    };
  }
  if (tag === 'canvas') {
    return {
      rule: 'drawing',
      replacement: '<g-chart> for a chart, else put the canvas in <g-custom>',
    };
  }
  if (tag === 'pre') {
    return /\bmermaid\b/.test(attributeOf(element, 'class') ?? '')
      ? {
          rule: 'code-block',
          replacement: '<g-diagram>mermaid source</g-diagram>',
        }
      : {
          rule: 'code-block',
          replacement: '<g-code lang="…">escaped text</g-code>',
        };
  }
  if (tag === 'details' || tag === 'summary') {
    return {
      rule: 'disclosure',
      replacement: '<g-details summary="…">…</g-details>',
    };
  }
  if (CONTROLS.has(tag)) {
    return {
      rule: 'control',
      replacement:
        '<g-button href="…"> or <g-button open="/abs/path"> for an action, <g-choice name="…"> or <g-field name="…"> for an answer',
    };
  }
  if (tag === 'h5' || tag === 'h6') {
    return { rule: 'outside-set', replacement: '<h4>' };
  }
  if (tag === 'figure') {
    return {
      rule: 'outside-set',
      replacement:
        '<g-figure><img src="/abs/path.png" alt="…"><figcaption>…</figcaption></g-figure>',
    };
  }
  if (tag === 'progress' || tag === 'meter') {
    return {
      rule: 'outside-set',
      replacement: '<g-progress value="…" max="…" label="…">',
    };
  }
  return {
    rule: 'outside-set',
    replacement:
      'not in the set — write it as plain text in a component (h1–h4, p, ul, ol, a, strong, em, code, span…), or put it in <g-custom>',
  };
}

function scriptLength(element: Element): number {
  return element.childNodes
    .map((child) => ('value' in child ? child.value : ''))
    .join('').length;
}

function ownedReplacement(tag: string): Verdict {
  switch (tag) {
    case 'img':
    case 'figcaption':
      return {
        rule: 'bare-image',
        replacement:
          '<g-figure><img src="/abs/path.png" alt="…"><figcaption>…</figcaption></g-figure>',
      };
    case 'audio':
    case 'video':
    case 'source':
    case 'track':
      return {
        rule: 'bare-media',
        replacement:
          '<g-media><video controls src="/abs/path.mp4"></video></g-media>',
      };
    case 'dl':
    case 'dt':
    case 'dd':
      return { rule: 'bare-list', replacement: '<g-kv><dl>…</dl></g-kv>' };
    case 'option':
      return {
        rule: 'control',
        replacement:
          '<g-choice name="…"><option value="…">…</option></g-choice>',
      };
    default:
      return {
        rule: 'bare-table',
        replacement:
          '<g-table><table>…</table></g-table> (add matrix for a grid of values that should scroll)',
      };
  }
}

/** The component a layout container's own style or name asks for. */
function layoutReplacement(element: Element): string {
  const style = (attributeOf(element, 'style') ?? '').toLowerCase();
  if (/display\s*:\s*(?:inline-)?grid/.test(style)) {
    const columns = gridColumns(style);
    return columns === null
      ? '<g-grid cols="2">…</g-grid>'
      : `<g-grid cols="${columns}">…</g-grid>`;
  }
  if (/display\s*:\s*(?:inline-)?flex/.test(style)) {
    return /flex-direction\s*:\s*column/.test(style)
      ? '<g-section>…</g-section>'
      : '<g-row>…</g-row> for badges and short items, <g-grid cols="…"> for cards';
  }
  switch (element.tagName) {
    case 'header':
      return '<g-header><h1>…</h1>…</g-header>';
    case 'section':
    case 'article':
    case 'main':
      return '<g-section><h2>…</h2>…</g-section> (the page itself is the shell: no wrapper)';
    default:
      return '<g-section>, <g-card> or <g-grid>, by what it holds (the page itself is the shell: no wrapper)';
  }
}

/** How many columns a grid's own style names, clamped to what g-grid takes. */
function gridColumns(style: string): number | null {
  const template = /grid-template-columns\s*:\s*([^;]+)/.exec(style)?.[1];
  if (template === undefined) {
    return null;
  }
  const repeat = /repeat\(\s*(\d+)/.exec(template);
  const count =
    repeat !== null
      ? Number(repeat[1])
      : template.trim().split(/\s+(?![^(]*\))/).length;
  return Math.min(4, Math.max(2, count));
}

/** A style, class or handler attribute outside the set, on an element it allows. */
function attributeProblem(element: Element): Verdict | null {
  const style = attributeOf(element, 'style');
  if (style !== null && style.trim() !== '') {
    return { rule: 'style-attribute', replacement: STYLE_REPLACEMENT };
  }
  const classes = (attributeOf(element, 'class') ?? '')
    .split(/\s+/)
    .filter(Boolean);
  if (classes.some((name) => !name.startsWith('g-'))) {
    return {
      rule: 'class',
      replacement:
        'remove the class; the components carry their own look — put a one-off look in <g-custom>',
    };
  }
  if (element.attrs.some((attribute) => /^on[a-z]/.test(attribute.name))) {
    return {
      rule: 'inline-handler',
      replacement:
        'remove the handler; a component carries its behaviour — put custom behaviour in <g-custom>',
    };
  }
  return null;
}

/** The component a mistyped tag most likely meant, within two edits. */
function nearestComponent(tag: string): ArtifactComponentTag | null {
  let best: ArtifactComponentTag | null = null;
  let bestDistance = 3;
  for (const name of ARTIFACT_COMPONENT_TAGS) {
    const distance = editDistance(tag, name);
    if (distance < bestDistance) {
      best = name;
      bestDistance = distance;
    }
  }
  return best;
}

function editDistance(a: string, b: string): number {
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const current = [i];
    for (let j = 1; j <= b.length; j++) {
      current[j] = Math.min(
        previous[j]! + 1,
        current[j - 1]! + 1,
        previous[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    }
    previous = current;
  }
  return previous[b.length]!;
}
