import { BadRequestException } from '@packages/common';
import {
  defaultTreeAdapter,
  type DefaultTreeAdapterMap,
  html as parse5Html,
  parse,
  type TreeAdapter,
} from 'parse5';

/**
 * The folder, under an artifact, that holds its pictures. A stored page points at
 * a picture as `images/<name>`, and the store that writes the pictures and the
 * renderer that inlines them both need that spelling, so it is named once here.
 */
export const ARTIFACT_IMAGES_DIR = 'images';

/**
 * The formats a stored picture may be in, by file extension. Named beside the
 * reference grammar so the store, the policy that sniffs the bytes and the page
 * renderer that recognises a stored reference all draw from one list.
 */
export const ARTIFACT_IMAGE_EXTENSIONS = [
  'png',
  'jpg',
  'webp',
  'gif',
  'avif',
] as const;

export type ArtifactImageExtension = (typeof ARTIFACT_IMAGE_EXTENSIONS)[number];

export type ArtifactImageMediaType =
  'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif' | 'image/avif';

/** The media type each stored image is served under, by its extension. */
export const ARTIFACT_IMAGE_MEDIA_TYPE: Record<
  ArtifactImageExtension,
  ArtifactImageMediaType
> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  avif: 'image/avif',
};

/** Whether a file extension is one of the formats a stored picture may be in. */
export function isArtifactImageExtension(
  value: string,
): value is ArtifactImageExtension {
  return (ARTIFACT_IMAGE_EXTENSIONS as readonly string[]).includes(value);
}

/**
 * The file name a stored picture is kept under: the hash of its bytes, then its
 * extension. Anything else is not one of the store's pictures, which is what keeps
 * the image route from being a way to name an arbitrary file.
 */
export const ARTIFACT_IMAGE_FILE = new RegExp(
  `^[0-9a-f]{64}\\.(${ARTIFACT_IMAGE_EXTENSIONS.join('|')})$`,
);

/**
 * The folder, under an artifact, that holds its audio and video. A stored page
 * points at one as `media/<name>`, which the served page turns into the media route.
 */
export const ARTIFACT_MEDIA_DIR = 'media';

/** The formats a stored audio or video file may be in, by file extension. */
export const ARTIFACT_MEDIA_EXTENSIONS = [
  'mp3',
  'aac',
  'm4a',
  'mp4',
  'mov',
  'wav',
  'ogg',
  'flac',
  'webm',
] as const;

export type ArtifactMediaExtension = (typeof ARTIFACT_MEDIA_EXTENSIONS)[number];

/** The media type each stored audio or video file is served under, by its extension. */
export const ARTIFACT_MEDIA_TYPE: Record<ArtifactMediaExtension, string> = {
  mp3: 'audio/mpeg',
  aac: 'audio/aac',
  m4a: 'audio/mp4',
  mp4: 'video/mp4',
  mov: 'video/quicktime',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
  flac: 'audio/flac',
  webm: 'video/webm',
};

/** Whether a file extension is one of the formats a stored media file may be in. */
export function isArtifactMediaExtension(
  value: string,
): value is ArtifactMediaExtension {
  return (ARTIFACT_MEDIA_EXTENSIONS as readonly string[]).includes(value);
}

/** The file name a stored media file is kept under, as {@link ARTIFACT_IMAGE_FILE} is for a picture. */
export const ARTIFACT_MEDIA_FILE = new RegExp(
  `^[0-9a-f]{64}\\.(${ARTIFACT_MEDIA_EXTENSIONS.join('|')})$`,
);

/** An `<img>` or `<image>` tag, to the first `>` after it: how a stored page's pictures are found. */
const IMG_TAG = /<(?:img|image)(?=[\s/>])[^>]*>/gi;

/** An `<audio>`, `<video>` or `<source>` tag, read as {@link IMG_TAG} reads an image. */
const MEDIA_TAG = /<(?:audio|video|source)(?=[\s/>])[^>]*>/gi;

/** A browser reads `<image` as `<img`. */
const IMG_OPENING = /<(?:img|image)(?=[\s/]|$)/i;
const MEDIA_OPENING = /<(?:audio|video|source)(?=[\s/]|$)/i;

const IMAGE_ELEMENTS: ReadonlySet<string> = new Set(['img']);
const MEDIA_ELEMENTS: ReadonlySet<string> = new Set([
  'audio',
  'video',
  'source',
]);

type Node = DefaultTreeAdapterMap['node'];

const HTML_NAMESPACE = parse5Html.NS.HTML;

/** Browsers stop nesting a page's tree at this depth; the parser's time grows with the square of it. */
const MAX_NESTING = 512;

export const ARTIFACT_NESTING_TOO_DEEP = 'ARTIFACT_NESTING_TOO_DEEP';

/** A tree adapter that refuses a page past {@link MAX_NESTING} levels, so a parse is never left to run on a deeper one. */
export function boundedTreeAdapter(): TreeAdapter<DefaultTreeAdapterMap> {
  const depths = new WeakMap<object, number>();
  const note = (parent: Node, child: Node): void => {
    const depth = (depths.get(parent) ?? 0) + 1;
    if (depth > MAX_NESTING) {
      throw new BadRequestException(
        ARTIFACT_NESTING_TOO_DEEP,
        `this page nests tags more than ${MAX_NESTING} levels deep, where a browser stops nesting — flatten the markup`,
      );
    }
    depths.set(child, depth);
  };
  return {
    ...defaultTreeAdapter,
    appendChild: (parent, child) => {
      note(parent, child);
      defaultTreeAdapter.appendChild(parent, child);
    },
    insertBefore: (parent, child, reference) => {
      note(parent, child);
      defaultTreeAdapter.insertBefore(parent, child, reference);
    },
  };
}

interface PageSources {
  /** The `src` attributes of the elements, in the order the page has them. */
  spans: [start: number, end: number][];
  /** False when the page ends inside a tag that would have been one of them. */
  whole: boolean;
}

/**
 * The elements a browser builds from the page's markup, found by the browser's own
 * parser: what sits in an attribute value, a comment, a script, a style, a textarea
 * or a title is text there, and what the parser turns into an element is one here.
 */
function readSources(
  html: string,
  names: ReadonlySet<string>,
  opening: RegExp,
): PageSources {
  let cutInTag = false;
  const document = parse(html, {
    treeAdapter: boundedTreeAdapter(),
    sourceCodeLocationInfo: true,
    onParseError: (error) => {
      cutInTag ||= error.code === 'eof-in-tag';
    },
  });
  const spans: PageSources['spans'] = [];
  let read = 0;
  const pending: Node[] = [document];
  for (let node = pending.pop(); node !== undefined; node = pending.pop()) {
    if ('tagName' in node) {
      const location = node.sourceCodeLocation;
      read = Math.max(
        read,
        location?.startTag?.endOffset ?? 0,
        location?.endTag?.endOffset ?? 0,
      );
      const src = location?.attrs?.['src'];
      if (
        src &&
        names.has(node.tagName) &&
        node.namespaceURI === HTML_NAMESPACE
      ) {
        spans.push([src.startOffset, src.endOffset]);
      }
    } else if (node.sourceCodeLocation) {
      const { startOffset, endOffset } = node.sourceCodeLocation;
      read = Math.max(read, endOffset < html.length ? endOffset : startOffset);
    }
    for (const child of 'childNodes' in node ? node.childNodes : []) {
      pending.push(child);
    }
    for (const child of 'content' in node ? node.content.childNodes : []) {
      pending.push(child);
    }
  }
  spans.sort((a, b) => a[0] - b[0]);
  return { spans, whole: !cutInTag || !opening.test(html.slice(read)) };
}

/**
 * The attribute's own text (`src="…"`, `src = '…'`, `src=…`) with its value passed
 * through `map`. The attribute's spelling, the spacing round its `=` and the quote
 * it was written in are kept.
 */
const SRC_ATTRIBUTE = /^(src)(\s*=\s*)(?:"([^"]*)"|'([^']*)'|([^\s>]*))$/i;

function rewriteAttribute(
  attribute: string,
  map: (src: string) => string,
): string {
  const found = SRC_ATTRIBUTE.exec(attribute);
  const value = found?.[3] ?? found?.[4] ?? found?.[5];
  if (found === null || value === undefined) {
    return attribute;
  }
  const mapped = map(value);
  if (mapped === value) {
    return attribute;
  }
  let quote = '';
  if (found[3] !== undefined) {
    quote = '"';
  } else if (found[4] !== undefined) {
    quote = "'";
  }
  return `${found[1]}${found[2]}${writeSourceValue(mapped, quote)}`;
}

/**
 * A source value written back in the quote it was read in. A bare value stays bare
 * only while a browser would read it back unchanged; otherwise it is quoted.
 */
function writeSourceValue(value: string, quote: string): string {
  if (quote !== '') {
    return `${quote}${value}${quote}`;
  }
  return /^[^\s"'<>=`]+$/.test(value) ? value : `"${value}"`;
}

function rewriteSpans(
  html: string,
  spans: PageSources['spans'],
  map: (src: string) => string,
): string {
  let out = '';
  let copied = 0;
  for (const [start, end] of spans) {
    out +=
      html.slice(copied, start) + rewriteAttribute(html.slice(start, end), map);
    copied = end;
  }
  return out + html.slice(copied);
}

/**
 * Every `<img>` source in a page's markup passed through `map`. Every other byte,
 * and a tag a browser reads as text (in a comment, a script, an attribute value),
 * is written back as it was.
 */
export function mapImageSources(
  html: string,
  map: (src: string) => string,
): string {
  return rewriteSpans(
    html,
    readSources(html, IMAGE_ELEMENTS, IMG_OPENING).spans,
    map,
  );
}

/** Every `<audio>`, `<video>` and `<source>` source in a page's markup, as {@link mapImageSources} maps an image's. */
export function mapMediaSources(
  html: string,
  map: (src: string) => string,
): string {
  return rewriteSpans(
    html,
    readSources(html, MEDIA_ELEMENTS, MEDIA_OPENING).spans,
    map,
  );
}

/** One tag with its `src` value replaced by what `map` returns for it. */
const SRC_IN_TAG = /(^|\s)(src\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))/i;

function rewriteTag(tag: string, map: (src: string) => string): string {
  const found = SRC_IN_TAG.exec(tag);
  if (found === null) {
    return tag;
  }
  const start = found.index + (found[1] ?? '').length;
  const end = found.index + found[0].length;
  return `${tag.slice(0, start)}${rewriteAttribute(tag.slice(start, end), map)}${tag.slice(end)}`;
}

/**
 * Every `<img>` source of a stored page wherever it stands, a script string
 * included: serving needs it, since a version stored before the markup was told
 * from the text may hold a stored picture's name in a script string, which the
 * page still shows through its data URI.
 */
export function mapStoredImageSources(
  html: string,
  map: (src: string) => string,
): string {
  return mapTags(html, IMG_TAG, map);
}

/** Every `<audio>`, `<video>` and `<source>` source of a stored page, as {@link mapStoredImageSources} reads an image's. */
export function mapStoredMediaSources(
  html: string,
  map: (src: string) => string,
): string {
  return mapTags(html, MEDIA_TAG, map);
}

/** Only the part up to the page's last `>` is scanned, where every tag closes, so the scan stays linear. */
function mapTags(
  html: string,
  tags: RegExp,
  map: (src: string) => string,
): string {
  const end = html.lastIndexOf('>') + 1;
  let out = '';
  let copied = 0;
  for (const found of html.slice(0, end).matchAll(tags)) {
    const stop = found.index + found[0].length;
    out += html.slice(copied, found.index) + rewriteTag(found[0], map);
    copied = stop;
  }
  return out + html.slice(copied);
}

/**
 * Whether the page's `<img` tags all close: a page that ends inside one is refused
 * with that reason, since the browser drops the tag and its picture with nothing
 * said. A `>` inside a quoted value is part of the value, as it is to a browser.
 */
export function imageTagsAreWhole(html: string): boolean {
  return readSources(html, IMAGE_ELEMENTS, IMG_OPENING).whole;
}

/** Whether every `<audio`, `<video` and `<source` closes, as {@link imageTagsAreWhole} asks of images. */
export function mediaTagsAreWhole(html: string): boolean {
  return readSources(html, MEDIA_ELEMENTS, MEDIA_OPENING).whole;
}

/**
 * Whether an image or media source names a file on this machine, and so belongs to
 * the file policy. A source in another scheme (`data:`, `https:`, `blob:`) or a
 * protocol-relative host (`//cdn…`) is left to the browser, and so is an empty one.
 * A `file:` address IS a file on this machine. A bare `#fragment` or `?query`
 * names the page itself, not a file, and is left as written.
 *
 * Any other relative path is local on purpose: it then fails the policy's
 * absolute-path check with a reason the agent can act on, where leaving it alone
 * would ship a broken picture with no word about why.
 */
export function isLocalSource(src: string): boolean {
  const trimmed = src.trim();
  if (
    trimmed === '' ||
    trimmed.startsWith('#') ||
    trimmed.startsWith('?') ||
    trimmed.startsWith('//')
  ) {
    return false;
  }
  if (/^file:/i.test(trimmed)) {
    return true;
  }
  return !/^[a-z][a-z0-9+.-]*:/i.test(trimmed);
}
