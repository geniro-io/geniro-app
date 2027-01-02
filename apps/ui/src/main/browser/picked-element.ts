import type { BrowserPickedElement } from '../../shared/contracts';

const HIDDEN = '[hidden]';

const SECRETS: readonly (readonly [RegExp, string])[] = [
  [/\beyJ[\w-]{8,}\.[\w-]+(?:\.[\w-]*)?/g, HIDDEN],
  [
    /\b(?:sk|pk|rk|ghp|gho|ghs|ghu|ghr|github_pat|glpat|xox[a-z]|xapp|AKIA|ASIA|AIza)[-_]?[\w-]{12,}/g,
    HIDDEN,
  ],
  [/\b(bearer\s+)\S{6,}/gi, `$1${HIDDEN}`],
  [
    /\b((?:access|refresh|auth|api|id|session)?[-_ ]?(?:token|secret|password|passwd|key)\s*[:=]\s*)\S{4,}/gi,
    `$1${HIDDEN}`,
  ],
  [/(?<![\w+/=])(?=[\w+/=]*\d)(?=[\w+/=]*[A-Za-z])[\w+/=]{32,}/g, HIDDEN],
];

/** A page's text without what reads as a key, a token or a password. */
export function withoutSecrets(text: string): string {
  return SECRETS.reduce(
    (clean, [pattern, instead]) => clean.replace(pattern, instead),
    text,
  );
}

/** The address of a page without its query, hash and credentials, which can hold a key. */
export function plainAddress(url: string): string {
  try {
    const { protocol, host, pathname } = new URL(url);
    return withoutSecrets(
      protocol === 'http:' || protocol === 'https:'
        ? `${protocol}//${host}${pathname}`
        : protocol,
    );
  } catch {
    return '';
  }
}

const oneLine = (text: string, max: number): string => {
  const line = withoutSecrets(text.replace(/\s+/g, ' ').trim());
  return line.length > max ? `${line.slice(0, max - 1)}…` : line;
};

/** What {@link READ_ELEMENT} answers of the element, as the page gave it. */
export interface ReadElement {
  tag: string;
  selector: string;
  text: string;
  label: string;
  url: string;
}

const NAME_MAX = 120;
const TEXT_MAX = 500;
const SELECTOR_MAX = 600;

export function pickedElementOf({
  read,
  role,
  name,
  pageUrl,
  framed,
  width,
  height,
}: {
  read: ReadElement;
  role: string;
  name: string;
  pageUrl: string;
  framed: boolean;
  width: number;
  height: number;
}): BrowserPickedElement {
  const text = oneLine(read.text, TEXT_MAX);
  return {
    name:
      oneLine(name, NAME_MAX) ||
      oneLine(read.label, NAME_MAX) ||
      oneLine(read.text, 60) ||
      `<${read.tag}>`,
    tag: oneLine(read.tag, 60),
    role: oneLine(role, 60),
    url: plainAddress(pageUrl),
    ...(framed ? { frame: plainAddress(read.url) } : {}),
    selector: withoutSecrets(read.selector.slice(0, SELECTOR_MAX)),
    text,
    width: Math.round(width),
    height: Math.round(height),
  };
}

/**
 * Runs in the page on the picked node and changes nothing there. It reads no
 * field's value: a text field, a list and whatever is not drawn are passed over.
 */
export const READ_ELEMENT = `function () {
  const element = this.nodeType === Node.ELEMENT_NODE ? this : this.parentElement;
  const looksSecret = (value) => value.length > 64 || (/\\d/.test(value) && /[A-Za-z0-9_]{20,}/.test(value));
  const only = (root, selector) => {
    try { return root.querySelectorAll(selector).length === 1; } catch { return false; }
  };
  const named = (root, node) => {
    if (node.id && !looksSecret(node.id)) {
      const selector = '#' + CSS.escape(node.id);
      if (only(root, selector)) { return selector; }
    }
    for (const attribute of ['data-testid', 'data-test', 'data-cy']) {
      const value = node.getAttribute(attribute);
      if (value && !looksSecret(value)) {
        const selector = '[' + attribute + '="' + CSS.escape(value) + '"]';
        if (only(root, selector)) { return selector; }
      }
    }
    return null;
  };
  const within = (root, node) => {
    const steps = [];
    for (let at = node; at && at.nodeType === Node.ELEMENT_NODE; at = at.parentElement) {
      const short = named(root, at);
      if (short) { steps.unshift(short); break; }
      const tag = at.localName;
      const alike = at.parentElement ? [...at.parentElement.children].filter((other) => other.localName === tag) : [at];
      steps.unshift(CSS.escape(tag) + (alike.length > 1 ? ':nth-of-type(' + (alike.indexOf(at) + 1) + ')' : ''));
      if (only(root, steps.join(' > '))) { break; }
    }
    return steps.join(' > ');
  };
  const selectors = [];
  for (let node = element; node; ) {
    const root = node.getRootNode();
    selectors.unshift(within(root, node));
    node = root instanceof ShadowRoot ? root.host : null;
  }
  const fields = 'input, textarea, select, script, style, noscript, template';
  const words = [];
  let length = 0;
  if (!element.matches(fields)) {
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node && length < 2000; node = walker.nextNode()) {
      const parent = node.parentElement;
      const text = node.data.trim();
      if (text && parent && !parent.closest(fields) && parent.checkVisibility({ visibilityProperty: true })) {
        words.push(text);
        length += text.length;
      }
    }
  }
  return {
    tag: element.localName,
    selector: selectors.join(' >>> '),
    text: words.join(' '),
    label: element.getAttribute('aria-label') || element.getAttribute('placeholder') || element.getAttribute('alt') || element.getAttribute('title') || '',
    url: location.href,
  };
}`;
