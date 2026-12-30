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

const STATUS_NAME_MAX = 80;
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
  const title = lineOf(raw);
  if (title === '') {
    throw new TrackerReadError('TRACKER_TOOLS_CHANGED');
  }
  return title.length <= TASK_TITLE_MAX
    ? title
    : `${withoutHalfCharacter(title.slice(0, TASK_TITLE_MAX - 1)).trimEnd()}…`;
}

export function statusNameOf(raw: string): string {
  return lineOf(raw).slice(0, STATUS_NAME_MAX);
}

/** A description as a card holds it; one too long ends with where the rest is. */
export function descriptionOf(
  raw: string,
  tracker: string,
  url: string | null,
): { description: string | null; cut: boolean } {
  const text = withoutHiddenText(raw, true).trim();
  if (text.length <= TASK_DESCRIPTION_MAX) {
    return { description: text === '' ? null : text, cut: false };
  }
  const rest = `\n\nThe rest is in ${tracker}${url === null ? '.' : `: ${url}`}`;
  return {
    description:
      withoutHalfCharacter(text.slice(0, TASK_DESCRIPTION_MAX - rest.length)) +
      rest,
    cut: true,
  };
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
