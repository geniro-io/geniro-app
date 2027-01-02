import type { BrowserPickedElement } from '../../shared/contracts';

const HIDDEN = '[hidden]';

const SECRETS: readonly (readonly [RegExp, string])[] = [
  [/\beyJ[\w-]{8,}\.[\w-]+(?:\.[\w-]*)?/g, HIDDEN],
  [
    /\b[spr]k[-_](?:(?:live|test|ant|proj|admin|svcacct)[-_][\w-]{12,}|(?=[\w-]*[\dA-Z])[\w-]{16,})/g,
    HIDDEN,
  ],
  [
    /\b(?:gh[pousr]_|github_pat_|glpat-|xox[a-z]-|xapp-|AIza)[\w-]{12,}/g,
    HIDDEN,
  ],
  [/\bA(?:KIA|SIA)[A-Z\d]{12,}/g, HIDDEN],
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
  /** What its author calls it. */
  label: string;
  /** What names it when it has neither a label nor words: a title, or a picture inside it. */
  hint: string;
  url: string;
}

const NAME_MAX = 120;
const TEXT_MAX = 500;
const SELECTOR_MAX = 600;

export function pickedElementOf({
  read,
  role,
  pageUrl,
  framed,
  width,
  height,
}: {
  read: ReadElement;
  role: string;
  pageUrl: string;
  framed: boolean;
  width: number;
  height: number;
}): BrowserPickedElement {
  const text = oneLine(read.text, TEXT_MAX);
  return {
    name:
      oneLine(read.label, NAME_MAX) ||
      oneLine(read.text, 60) ||
      oneLine(read.hint, NAME_MAX) ||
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
 * field's value: a field, an editor and whatever is not drawn are passed over,
 * and the element's name is put together here, since Chromium's own accessible
 * name holds the values of the fields inside it. A name that reads as a key
 * never enters the selector, which then goes by the element's place.
 */
export const READ_ELEMENT = `function () {
  const element = this.nodeType === Node.ELEMENT_NODE ? this : this.parentElement;
  const secrets = [${SECRETS.map(([pattern]) => String(pattern)).join(', ')}];
  const looksSecret = (value) => value.length > 64
    || (/\\d/.test(value) && /[A-Za-z0-9_]{20,}/.test(value))
    || secrets.some((secret) => value.search(secret) !== -1);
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

  const fields = 'input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="textbox"], [role="searchbox"]';
  const typedIn = (node) => node.isContentEditable === true || node.matches(fields);
  const around = (node) => node.parentElement || (node.getRootNode() instanceof ShadowRoot ? node.getRootNode().host : null);
  const ofTheUser = (node) => {
    for (let at = node; at; at = around(at)) {
      if (typedIn(at)) { return true; }
    }
    return false;
  };
  const childrenOf = (node) => {
    if (node.shadowRoot) { return node.shadowRoot.childNodes; }
    const slotted = node.localName === 'slot' ? node.assignedNodes({ flatten: true }) : [];
    return slotted.length > 0 ? slotted : node.childNodes;
  };
  const wordsOf = (from) => {
    const words = [];
    let length = 0;
    const visit = (node, holder) => {
      if (length >= 2000) { return; }
      if (node.nodeType === Node.TEXT_NODE) {
        const text = node.data.trim();
        if (text && holder.checkVisibility({ visibilityProperty: true })) {
          words.push(text);
          length += text.length;
        }
      } else if (node.nodeType === Node.ELEMENT_NODE && !typedIn(node) && !node.matches('script, style, noscript, template')) {
        for (const child of childrenOf(node)) {
          visit(child, child.parentElement || node);
        }
      }
    };
    if (!ofTheUser(from)) { visit(from, from); }
    return words.join(' ');
  };

  const own = (name) => element.getAttribute(name) || '';
  const holder = around(element);
  const written = holder !== null && ofTheUser(holder);
  const calledBy = own('aria-labelledby').split(/\\s+/).filter(Boolean)
    .map((id) => element.getRootNode().getElementById(id)).filter(Boolean);
  const pressed = element.localName === 'input' && ['button', 'submit', 'reset'].includes(element.type);
  const label = written ? '' :
    calledBy.map(wordsOf).join(' ').trim()
    || own('aria-label')
    || [...(element.labels || [])].map(wordsOf).join(' ').trim()
    || (pressed ? element.value : '')
    || own('alt')
    || own('placeholder');
  const pictured = written || typedIn(element) ? undefined
    : [...element.querySelectorAll('[aria-label], [alt], [title], svg title')]
      .filter((node) => !ofTheUser(node))
      .map((node) => node.getAttribute('aria-label') || node.getAttribute('alt') || node.getAttribute('title') || (node.localName === 'title' ? node.textContent : ''))
      .find(Boolean);
  return {
    tag: element.localName,
    selector: selectors.join(' >>> '),
    text: wordsOf(element),
    label,
    hint: written ? '' : own('title') || pictured || '',
    url: location.href,
  };
}`;
