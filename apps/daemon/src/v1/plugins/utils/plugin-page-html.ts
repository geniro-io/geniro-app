import { createHash } from 'node:crypto';
import { posix } from 'node:path';

import { ImportType, initSync, parse as parseModule } from 'es-module-lexer';
import {
  defaultTreeAdapter,
  type DefaultTreeAdapterMap,
  parse,
  parseFragment,
  serializeOuter,
} from 'parse5';

import {
  artifactWrapperScript,
  baseStyleBlock,
  BODY_CONTENT_HEIGHT,
  FRAME_GROUND,
} from '../../agents/utils/artifact-page';
import {
  ARTIFACT_LAYER_ORDER,
  themeVar,
} from '../../agents/utils/artifact-runtime';
import type { PluginFiles } from './plugin-folder';
import { pluginPageScript } from './plugin-page-script';
import {
  type PluginSite,
  pluginSites,
  siteConnectSources,
  sitesAdmit,
  siteSources,
} from './plugin-sites';

type Element = DefaultTreeAdapterMap['element'];
type ChildNode = DefaultTreeAdapterMap['childNode'];
type ParentNode = DefaultTreeAdapterMap['parentNode'];

export interface PluginPageSource {
  files: PluginFiles;
  page: string;
  sites: readonly string[];
}

export interface BuiltPluginPage {
  html: string;
  /** The page's own Content-Security-Policy. */
  csp: string;
}

export type PluginPageBuild =
  ({ ok: true } & BuiltPluginPage) | { ok: false; error: string };

class PageProblem extends Error {}

const MEDIA_TYPES: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  avif: 'image/avif',
  svg: 'image/svg+xml',
  ico: 'image/x-icon',
  woff: 'font/woff',
  woff2: 'font/woff2',
  ttf: 'font/ttf',
  otf: 'font/otf',
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
  mp4: 'video/mp4',
  webm: 'video/webm',
};

/** The type a browser draws a file of this name as, or null when it draws none. */
export function pluginMediaType(path: string): string | null {
  return MEDIA_TYPES[posix.extname(path).slice(1).toLowerCase()] ?? null;
}

const REMOTE = /^(?:[a-z][a-z0-9+.-]*:)?\/\//i;
const SCHEME = /^[a-z][a-z0-9+.-]*:/i;
/** Nothing pads a page, which is as wide as the block; a focus ring goes inside its control, since the frame's edge cuts one outside. */
const PLUGIN_GROUND = `${FRAME_GROUND}\nhtml body { padding: 0; }\n:where(:focus-visible) { outline: 2px solid ${themeVar('primary')}; outline-offset: -2px; }`;
const HANDLER = /^on[a-z]{3,}$/;
const SCRIPT_URL = /^\s*j\s*a\s*v\s*a\s*s\s*c\s*r\s*i\s*p\s*t\s*:/i;
const DEPTH_MAX = 512;
const CSS_TOKENS =
  /\/\*[\s\S]*?(?:\*\/|$)|@import\b|url\(\s*(?:"((?:\\[\s\S]|[^"\\\n])*)"|'((?:\\[\s\S]|[^'\\\n])*)')|url\(([^"')]*)(\)?)|"(?:\\[\s\S]|[^"\\\n])*"?|'(?:\\[\s\S]|[^'\\\n])*'?/gi;
const JS_TYPES: ReadonlySet<string> = new Set([
  '',
  'module',
  'text/javascript',
  'application/javascript',
  'text/ecmascript',
  'application/ecmascript',
]);

const STATIC_IMPORTS: ReadonlySet<ImportType> = new Set([
  ImportType.Static,
  ImportType.StaticSourcePhase,
  ImportType.StaticDeferPhase,
]);

const isElement = (node: ChildNode): node is Element => 'tagName' in node;

const attribute = (element: Element, name: string): string | undefined =>
  element.attrs.find((attr) => attr.name === name)?.value;

function setAttribute(element: Element, name: string, value: string): void {
  const held = element.attrs.find((attr) => attr.name === name);
  if (held === undefined) {
    element.attrs.push({ name, value });
  } else {
    held.value = value;
  }
}

/** Text the parser would read as the end of the element it is written into. */
const scriptText = (text: string): string =>
  text.replace(/<(?=\/script|!--)/gi, '\\x3C');
const styleText = (text: string): string =>
  text.replace(/<\/(?=style)/gi, '<\\/');

/** The first import in `text` that names what it loads, as it is written there; a computed address stands in one-file bundles such as pdf.js, which never reach it. */
function deadImport(text: string): string | null {
  initSync();
  let imports: ReturnType<typeof parseModule>[0];
  try {
    [imports] = parseModule(text);
  } catch {
    return null;
  }
  const dead = imports.find(
    ({ t, n }) =>
      STATIC_IMPORTS.has(t) ||
      (t === ImportType.Dynamic && n !== undefined && /^\.{0,2}\/|:/.test(n)),
  );
  return dead === undefined ? null : text.slice(dead.ss, dead.se);
}

/** A page being put together from one plugin folder. */
class PageAssembly {
  private readonly sites: PluginSite[];
  private readonly deferred: string[] = [];

  constructor(private readonly source: PluginPageSource) {
    this.sites = pluginSites(source.sites);
  }

  document(): DefaultTreeAdapterMap['document'] {
    const { page } = this.source;
    let depth = 0;
    const document = parse(this.text(page, page, `page "${page}"`), {
      treeAdapter: {
        ...defaultTreeAdapter,
        onItemPush: ({ tagName }) => {
          depth += 1;
          if (depth > DEPTH_MAX) {
            this.problem(
              page,
              `<${tagName}>`,
              `nested deeper than ${DEPTH_MAX} elements`,
            );
          }
        },
        onItemPop: () => {
          depth -= 1;
        },
      },
    });
    this.visit(document);
    return document;
  }

  deferredScripts(): string {
    return this.deferred.join('');
  }

  private problem(at: string, what: string, reason: string): never {
    throw new PageProblem(`${at}: ${what}: ${reason}`);
  }

  private text(path: string, at: string, what: string): string {
    const file = this.source.files.get(path);
    if (file === undefined) {
      return this.problem(at, what, 'no such file');
    }
    return file.bytes
      .toString('utf8')
      .replace(/^\uFEFF/, '')
      .replace(/\r\n?/g, '\n')
      .replaceAll('\u0000', '\uFFFD');
  }

  /** The folder's own file `reference` names, seen from the file `at`. */
  private local(reference: string, at: string, what: string): string {
    let path: string;
    try {
      path = decodeURIComponent(reference.replace(/[?#].*$/s, ''));
    } catch {
      return this.problem(at, what, 'not a path that can be read');
    }
    const joined = posix.join(posix.dirname(at), path).normalize('NFC');
    if (path.startsWith('/') || joined === '..' || joined.startsWith('../')) {
      return this.problem(at, what, "a path out of the plugin's folder");
    }
    if (!this.source.files.has(joined)) {
      return this.problem(at, what, 'no such file');
    }
    return joined;
  }

  /** A picture, sound or font: written in when it is the folder's, kept when it is a named site's. */
  private media(reference: string, at: string, what: string): string {
    const address = reference.trim();
    if (address === '' || address.startsWith('#')) {
      return reference;
    }
    if (/^(?:data|blob|about):/i.test(address)) {
      return reference;
    }
    if (REMOTE.test(address) || SCHEME.test(address)) {
      let url: URL;
      try {
        url = new URL(address);
      } catch {
        return this.problem(
          at,
          what,
          'write the whole address, https:// included',
        );
      }
      if (url.protocol !== 'https:' && url.protocol !== 'http:') {
        return this.problem(at, what, 'only https and http addresses load');
      }
      const port =
        url.port === ''
          ? url.protocol === 'https:'
            ? 443
            : 80
          : Number(url.port);
      return sitesAdmit(this.sites, url.hostname, port)
        ? reference
        : this.problem(at, what, `${url.host} is not in \`sites\``);
    }
    const path = this.local(address, at, what);
    const type = pluginMediaType(path) ?? 'application/octet-stream';
    return `data:${type};base64,${this.source.files.get(path)!.bytes.toString('base64')}`;
  }

  private css(text: string, at: string): string {
    return text.replace(
      CSS_TOKENS,
      (
        match: string,
        double: string | undefined,
        single: string | undefined,
        bare: string | undefined,
        end: string | undefined,
      ) => {
        if (/^@import/i.test(match)) {
          return this.problem(
            at,
            '@import',
            'not supported; use <link rel="stylesheet">',
          );
        }
        const reference =
          double ?? single ?? (end === ')' ? bare?.trim() : undefined);
        return reference === undefined
          ? match
          : `url("${this.media(reference, at, `url(${reference})`)}"${end ?? ''}`;
      },
    );
  }

  private visit(parent: ParentNode): void {
    for (const node of [...parent.childNodes]) {
      if (!isElement(node)) {
        continue;
      }
      this.element(node, parent);
      if ('content' in node) {
        this.visit(node.content);
      }
      this.visit(node);
    }
  }

  private element(element: Element, parent: ParentNode): void {
    const { page } = this.source;
    for (const { name, value } of element.attrs) {
      if (HANDLER.test(name)) {
        this.problem(
          page,
          `<${element.tagName} ${name}="…">`,
          'a handler written in HTML does not run; put it into the script file',
        );
      }
      if (
        SCRIPT_URL.test(value) &&
        ['href', 'src', 'action', 'formaction'].includes(name)
      ) {
        this.problem(
          page,
          `<${element.tagName} ${name}="javascript:…">`,
          'a javascript: address does not run; put it into the script file',
        );
      }
    }
    const drop = (): void => {
      parent.childNodes = parent.childNodes.filter((node) => node !== element);
    };
    switch (element.tagName) {
      case 'base':
        drop();
        return;
      case 'meta':
        if (/^refresh$/i.test(attribute(element, 'http-equiv') ?? '')) {
          drop();
        }
        return;
      case 'link':
        this.link(element, parent, drop);
        return;
      case 'script':
        this.script(element, drop);
        return;
      case 'style':
        this.writeText(
          element,
          styleText(this.css(this.textOf(element), page)),
        );
        return;
      default:
        this.mediaAttributes(element);
    }
  }

  private textOf(element: Element): string {
    return element.childNodes
      .map((node) => ('value' in node ? node.value : ''))
      .join('');
  }

  private writeText(element: Element, value: string): void {
    element.childNodes = [{ nodeName: '#text', value, parentNode: element }];
  }

  private link(element: Element, parent: ParentNode, drop: () => void): void {
    const { page } = this.source;
    const rel = (attribute(element, 'rel') ?? '').toLowerCase().split(/\s+/);
    const href = attribute(element, 'href')?.trim() ?? '';
    if (!rel.includes('stylesheet') || rel.includes('alternate')) {
      drop();
      return;
    }
    const what = `<link rel="stylesheet" href="${href}">`;
    if (REMOTE.test(href) || SCHEME.test(href)) {
      this.problem(
        page,
        what,
        'a stylesheet must be a file of the plugin, never an address',
      );
    }
    const path = this.local(href, page, what);
    const style = parseFragment('<style></style>').childNodes[0] as Element;
    const media = attribute(element, 'media');
    if (media !== undefined) {
      setAttribute(style, 'media', media);
    }
    this.writeText(
      style,
      styleText(this.css(this.text(path, page, what), path)),
    );
    style.parentNode = parent;
    parent.childNodes = parent.childNodes.map((node) =>
      node === element ? style : node,
    );
  }

  private script(element: Element, drop: () => void): void {
    const { page } = this.source;
    const src = attribute(element, 'src')?.trim();
    const type = (attribute(element, 'type') ?? '').trim().toLowerCase();
    if (src === undefined) {
      if (JS_TYPES.has(type)) {
        this.refuseImports(this.textOf(element), page);
      }
      return;
    }
    const what = `<script src="${src}">`;
    if (REMOTE.test(src) || SCHEME.test(src)) {
      this.problem(
        page,
        what,
        'a script must be a file of the plugin, never an address',
      );
    }
    const path = this.local(src, page, what);
    const text = this.text(path, page, what);
    if (JS_TYPES.has(type)) {
      this.refuseImports(text, path);
    }
    this.writeText(element, scriptText(text));
    const defer = attribute(element, 'defer') !== undefined;
    element.attrs = element.attrs.filter(
      ({ name }) =>
        !['src', 'defer', 'async', 'integrity', 'crossorigin'].includes(name),
    );
    if (defer && type !== 'module') {
      this.deferred.push(serializeOuter(element));
      drop();
    }
  }

  private refuseImports(text: string, at: string): void {
    const dead = deadImport(text);
    if (dead !== null) {
      this.problem(
        at,
        dead.replace(/\s+/g, ' ').slice(0, 120),
        'a script cannot import; bundle it into one file',
      );
    }
  }

  private mediaAttributes(element: Element): void {
    const { page } = this.source;
    const named = (name: string): string => `<${element.tagName} ${name}>`;
    const style = attribute(element, 'style');
    if (style !== undefined) {
      setAttribute(element, 'style', this.css(style, page));
    }
    const loads =
      ['img', 'source', 'audio', 'video', 'track'].includes(element.tagName) ||
      (element.tagName === 'input' && attribute(element, 'type') === 'image');
    for (const name of loads
      ? ['src', 'poster']
      : element.tagName === 'image'
        ? ['href']
        : []) {
      const value = attribute(element, name);
      if (value !== undefined) {
        setAttribute(
          element,
          name,
          this.media(value, page, `<${element.tagName} ${name}="${value}">`),
        );
      }
    }
    const srcset = loads ? attribute(element, 'srcset') : undefined;
    if (srcset !== undefined && !srcset.includes('data:')) {
      setAttribute(
        element,
        'srcset',
        srcset
          .split(',')
          .map((candidate) => {
            const [address = '', ...size] = candidate.trim().split(/\s+/);
            return [this.media(address, page, named('srcset')), ...size].join(
              ' ',
            );
          })
          .join(', '),
      );
    }
  }
}

function elementNamed(parent: ParentNode, name: string): Element {
  const found = parent.childNodes.find(
    (node): node is Element => isElement(node) && node.tagName === name,
  );
  if (found === undefined) {
    throw new PageProblem(`the page has no <${name}>`);
  }
  return found;
}

/** The policy's source for every script the finished page holds, by its text. */
function scriptHashes(parent: ParentNode): string[] {
  return parent.childNodes.flatMap((node) => {
    if (!isElement(node)) {
      return [];
    }
    if (node.tagName !== 'script') {
      return scriptHashes(node);
    }
    const text = node.childNodes
      .map((child) => ('value' in child ? child.value : ''))
      .join('');
    return JS_TYPES.has((attribute(node, 'type') ?? '').trim().toLowerCase())
      ? [`'sha256-${createHash('sha256').update(text).digest('base64')}'`]
      : [];
  });
}

/**
 * What the framed page may load. Scripts run by the hash of their approved text
 * alone, so nothing a site answers becomes code. With no `sites` the page is shut:
 * it reaches nothing at all.
 *
 * On the Mac the default session's proxy is a second lock behind this one
 * (`apps/ui/src/main/network-lockdown.ts`); on a paired device it is the only one.
 */
export function pluginPageCsp(
  scripts: readonly string[],
  sites: readonly PluginSite[],
): string {
  const loads = ['data:', ...siteSources(sites)].join(' ');
  return [
    "default-src 'none'",
    `script-src ${[...new Set(scripts)].join(' ')}`,
    "style-src 'unsafe-inline'",
    `connect-src ${sites.length === 0 ? "'none'" : siteConnectSources(sites).join(' ')}`,
    `img-src ${loads}`,
    `media-src ${loads}`,
    `font-src ${loads}`,
    "base-uri 'none'",
    "form-action 'none'",
  ].join('; ');
}

/**
 * One document out of a plugin's folder: its styles, scripts and pictures written
 * into the page it names, under Geniro's own scripts, or the first reason it
 * cannot be built. One document, since a frame in an opaque origin sends a paired
 * device's gateway no cookie, and each file asked for apart would need a way in
 * of its own.
 *
 * `open` lets it reach the sites it names; `acts` lets its links and buttons
 * work. Neither holds for a preview.
 */
export function buildPluginPage(
  source: PluginPageSource,
  { open, acts }: { open: boolean; acts: boolean },
): PluginPageBuild {
  try {
    const assembly = new PageAssembly(source);
    const document = assembly.document();
    const html = elementNamed(document, 'html');
    const head = elementNamed(html, 'head');
    const body = elementNamed(html, 'body');
    head.childNodes = [
      ...parseFragment(
        `<script data-geniro="page">${pluginPageScript(acts)}</script><style data-geniro="layers">${ARTIFACT_LAYER_ORDER}</style>`,
      ).childNodes,
      ...head.childNodes,
    ];
    body.childNodes = [
      ...body.childNodes,
      ...parseFragment(
        `${assembly.deferredScripts()}${baseStyleBlock(PLUGIN_GROUND)}<script data-geniro="wrapper">${artifactWrapperScript({ measure: BODY_CONTENT_HEIGHT, pictures: false })}</script>`,
      ).childNodes,
    ];
    const text = `<!doctype html>${serializeOuter(html)}`;
    return {
      ok: true,
      html: text,
      csp: pluginPageCsp(
        scriptHashes(parse(text)),
        open ? pluginSites(source.sites) : [],
      ),
    };
  } catch (error) {
    if (error instanceof PageProblem) {
      return { ok: false, error: error.message };
    }
    throw error;
  }
}
