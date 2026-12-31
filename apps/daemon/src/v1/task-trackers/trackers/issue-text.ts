import { type DefaultTreeAdapterMap, parseFragment } from 'parse5';
import { z } from 'zod';

import { withoutHiddenText } from '../../agents/utils/hidden-text';
import { TrackerReadError } from '../../mcp-registry/utils/tracker-read-error';
import {
  TASK_DESCRIPTION_MAX,
  TASK_TITLE_MAX,
  type TaskPriority,
} from '../../tasks/tasks.types';
import { issueKeyOfRef } from '../../tasks/utils/task-tracker';

const NAME_MAX = 80;
const LABELS_MAX = 20;
/** How much of an issue's text a list of fifty carries. */
export const LISTED_TEXT_MAX = 4_000;
const LINK_MAX = 500;
const DAY = /^\d{4}-\d{2}-\d{2}/;

export const IssueKeySchema = z
  .string()
  .max(60)
  .regex(/^[A-Za-z][A-Za-z0-9_]*-\d+$/);

export const isIssueKey = (text: string): boolean =>
  IssueKeySchema.safeParse(text).success;

/** An answer read against its shape; any other shape is a tracker that changed its tools. */
export function readAnswer<T>(schema: z.ZodType<T>, answer: unknown): T {
  const read = schema.safeParse(answer);
  if (!read.success) {
    throw new TrackerReadError('TRACKER_TOOLS_CHANGED');
  }
  return read.data;
}

/** A title as a card holds it: one line, nothing hidden, within the limit. */
export function titleOf(raw: string): string {
  const title = passive(lineOf(raw));
  if (title === '') {
    throw new TrackerReadError('TRACKER_TOOLS_CHANGED');
  }
  return title.length <= TASK_TITLE_MAX
    ? title
    : `${withoutHalfCharacter(title.slice(0, TASK_TITLE_MAX - 1)).trimEnd()}…`;
}

/** A status, a label, a project, a person or a site as one short line. */
export function nameOf(raw: string): string {
  return withoutHalfCharacter(lineOf(raw).slice(0, NAME_MAX));
}

export function labelsOf(raw: readonly string[]): string[] {
  return [...new Set(raw.map(nameOf))]
    .filter((label) => label !== '')
    .slice(0, LABELS_MAX);
}

/** A description as a card holds it; one too long ends with where the rest is. */
export function descriptionOf(
  raw: string,
  tracker: string,
  url: string | null,
  max = TASK_DESCRIPTION_MAX,
): { description: string | null; cut: boolean } {
  const text = passive(withoutHiddenText(raw, true).trim());
  if (text.length <= max) {
    return { description: text === '' ? null : text, cut: false };
  }
  const rest = `\n\nThe rest is in ${tracker}${url === null ? '.' : `: ${url}`}`;
  return {
    description: withoutHalfCharacter(text.slice(0, max - rest.length)) + rest,
    cut: true,
  };
}

const WEB_PICTURE = /!\[([^[\]\n]*)\](?=\(\s*<?https:)/gi;
/** Where a link's or a definition's address starts, and enough of it to tell where it leads. */
const ADDRESS = /\](?=(\(|:)[\s<>]*([^\s)>]{0,300}))/g;
const LOCAL_ADDRESS = /^(?:[/#]|(?:open|reveal):)/i;
const LOCAL_AUTOLINK = /<(?=(?:open|reveal):)/gi;

/**
 * An issue's text with nothing in it that Geniro would load or open on this
 * Mac: a picture of the web becomes a link to it, any other picture and a link
 * to a local file or to a page of the app stand as plain text. The card keeps
 * this text after Unlink too. One space takes each apart, which changes no
 * meaning of code that only looks like one (`vec![1]`).
 */
function passive(text: string): string {
  return text
    .replace(WEB_PICTURE, (_, name: string) => `[${name || 'Picture'}]`)
    .replaceAll('![', '! [')
    .replace(ADDRESS, (_, mark: string, address: string) =>
      LOCAL_ADDRESS.test(plainAddress(address)) ? '] ' : ']',
    )
    .replace(LOCAL_AUTOLINK, '< ');
}

/** An address as the page reads it: its entities, escapes and percent signs resolved. */
function plainAddress(address: string): string {
  const read = textOfHtml(address).replace(/\\([!-/:-@[-`{-~])/g, '$1');
  try {
    return decodeURIComponent(read);
  } catch {
    return read;
  }
}

/** A link to the issue `key`, only when it leads to that issue on the tracker itself. */
export function issueLink(
  raw: string | null | undefined,
  host: string,
  key: string,
): string | null {
  const url = raw && raw.length <= LINK_MAX ? URL.parse(raw) : null;
  return url?.protocol === 'https:' &&
    url.host === host &&
    url.username === '' &&
    url.password === '' &&
    issueKeyOfRef(url.href) === key.toUpperCase()
    ? url.href
    : null;
}

export function dayOf(raw: string | null | undefined): string | null {
  return DAY.exec(raw ?? '')?.[0] ?? null;
}

export function instantOf(raw: string | null | undefined): string | null {
  const at = Date.parse(raw ?? '');
  return Number.isNaN(at) ? null : new Date(at).toISOString();
}

const PRIORITIES: Readonly<Record<string, TaskPriority>> = {
  urgent: 'urgent',
  highest: 'urgent',
  high: 'high',
  medium: 'medium',
  low: 'low',
  lowest: 'low',
};

export function priorityOf(name: string | null | undefined): TaskPriority {
  return PRIORITIES[name?.trim().toLowerCase() ?? ''] ?? 'none';
}

const BLOCKS: ReadonlySet<string> = new Set([
  'p',
  'div',
  'br',
  'li',
  'tr',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'pre',
  'blockquote',
  'ul',
  'ol',
  'table',
]);

export function textOfHtml(html: string): string {
  const read = (node: DefaultTreeAdapterMap['node']): string => {
    if ('value' in node) {
      return node.value;
    }
    const inner =
      'childNodes' in node ? node.childNodes.map(read).join('') : '';
    return 'tagName' in node && BLOCKS.has(node.tagName) ? `${inner}\n` : inner;
  };
  return tidy(read(parseFragment(html)));
}

const ADF_BLOCKS: ReadonlySet<string> = new Set([
  'paragraph',
  'heading',
  'listItem',
  'codeBlock',
  'blockquote',
  'hardBreak',
  'tableRow',
]);

export function textOfAdf(document: unknown): string {
  const read = (node: unknown): string => {
    if (typeof node !== 'object' || node === null) {
      return '';
    }
    const { type, text, content } = node as Record<string, unknown>;
    const inner =
      typeof text === 'string'
        ? text
        : Array.isArray(content)
          ? content.map(read).join('')
          : '';
    return typeof type === 'string' && ADF_BLOCKS.has(type)
      ? `${inner}\n`
      : inner;
  };
  return tidy(read(document));
}

function withoutHalfCharacter(text: string): string {
  return text.replace(/[\uD800-\uDBFF]$/, '');
}

function tidy(text: string): string {
  return text.replace(/\n{3,}/g, '\n\n').trim();
}

function lineOf(raw: string): string {
  return withoutHiddenText(raw.replace(/\s+/g, ' '), false).trim();
}
