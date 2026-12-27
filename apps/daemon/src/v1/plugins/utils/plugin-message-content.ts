import { pointerGet } from '../../agents/utils/a2ui/a2ui-apply';
import { withoutHiddenText } from '../../agents/utils/hidden-text';
import { asRecord } from '../../agents/utils/json-util';
import { redactSecrets } from '../../diagnostics/utils/redact';
import {
  PLUGIN_MESSAGE_ITEMS_MAX,
  type PluginMessageFile,
  type PluginMessageKind,
  type PluginNotice,
} from '../plugins.types';

const TITLE_MAX = 200;
const NOTE_MAX = 400;
const TASK_MAX = 4_000;
const ID_MAX = 200;
const URL_MAX = 2_000;

/** One item as it is kept: `row` is its place in the run's own list, which a button's `*` stands for. */
export interface StoredMessageItem {
  row: number;
  id: string;
  mark: string;
  title: string;
  note: string | null;
  projectId: string | null;
  link: string | null;
  at: string | null;
  task: string | null;
}

export interface PluginMessageContent {
  title: string;
  intro: string | null;
  items: StoredMessageItem[];
  notices: PluginNotice[];
  /** What the run printed: the values a pressed button takes are read from here. */
  data: unknown;
  /** The items answered in the messages before this one, by `answerKey`, newest last. */
  answered: string[];
}

/** Answers carried from message to message; an item answered longer ago may come back. */
const ANSWERED_KEPT = 1_000;

export interface StoredAnswer {
  kind: 'button' | 'start';
  label: string;
  at: string;
  /** The start request behind a pressed Start. */
  startId?: string;
}
/** By the item's number. */
export type StoredAnswers = Record<string, StoredAnswer>;

/** A message row's JSON columns read back; a row Geniro did not write whole reads as empty. */
export function readContent(
  kind: PluginMessageKind,
  text: string,
): PluginMessageContent {
  const value = asRecord(JSON.parse(text));
  return {
    title: '',
    intro: null,
    notices: [],
    data: null,
    answered: [],
    ...value,
    items:
      kind === 'items' ? ((value?.items ?? []) as StoredMessageItem[]) : [],
  };
}

function line(value: unknown, max: number): string | null {
  if (typeof value !== 'string' && typeof value !== 'number') {
    return null;
  }
  const clean = withoutHiddenText(
    String(value).replace(/\s+/g, ' '),
    false,
  ).trim();
  const characters = [...redactSecrets(clean)];
  return characters.length === 0
    ? null
    : characters.length > max
      ? `${characters.slice(0, max - 1).join('')}…`
      : characters.join('');
}

function text(value: unknown, max: number): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const clean = redactSecrets(withoutHiddenText(value, true).trim());
  return clean === '' ? null : [...clean].slice(0, max).join('');
}

function httpsLink(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > URL_MAX) {
    return null;
  }
  try {
    const url = new URL(value);
    return url.protocol === 'https:' &&
      url.username === '' &&
      url.password === ''
      ? url.href
      : null;
  } catch {
    return null;
  }
}

function instant(value: unknown): string | null {
  const at = typeof value === 'string' ? Date.parse(value) : NaN;
  return Number.isNaN(at) ? null : new Date(at).toISOString();
}

/** The items a run's result holds where the plugin says, as plain text; or why there are none to read. */
export function readMessageItems(
  message: PluginMessageFile,
  data: unknown,
  projectIdOf: (name: string) => string | null,
):
  | { ok: true; intro: string | null; items: StoredMessageItem[] }
  | { ok: false; error: string } {
  const rows = pointerGet(data, message.items);
  if (!Array.isArray(rows)) {
    return {
      ok: false,
      error: `there is no list at ${message.items || '/'} of what it printed`,
    };
  }
  const items: StoredMessageItem[] = [];
  const ids = new Set<string>();
  for (const [row, value] of rows.entries()) {
    const entry = asRecord(value);
    const id = line(entry?.id, ID_MAX);
    const title = line(entry?.title, TITLE_MAX);
    if (id === null || title === null || ids.has(id)) {
      continue;
    }
    ids.add(id);
    const project = line(entry?.project, ID_MAX);
    items.push({
      row,
      id,
      mark: line(entry?.mark, ID_MAX) ?? '',
      title,
      note: line(entry?.note, NOTE_MAX),
      projectId: project === null ? null : projectIdOf(project),
      link: httpsLink(entry?.link),
      at: instant(entry?.at),
      task: text(entry?.task, TASK_MAX),
    });
  }
  return rows.length > 0 && items.length === 0
    ? {
        ok: false,
        error: `none of the items at ${message.items || '/'} has an id and a title`,
      }
    : {
        ok: true,
        intro:
          message.intro === undefined
            ? null
            : line(pointerGet(data, message.intro), NOTE_MAX),
        items,
      };
}

/** What of a run's items the user has not answered yet, by the mark each carried when they did. */
export function withoutAnswered(
  items: readonly StoredMessageItem[],
  answered: ReadonlySet<string>,
): StoredMessageItem[] {
  return items
    .filter((item) => !answered.has(answerKey(item)))
    .slice(0, PLUGIN_MESSAGE_ITEMS_MAX);
}

/** Every answer the next message of a place must know, once `message` was answered as `answers` says. */
export function answeredThrough(
  { items, answered }: Pick<PluginMessageContent, 'items' | 'answered'>,
  answers: StoredAnswers,
): string[] {
  const now = items.filter((_, index) => answers[index + 1] !== undefined);
  return [...new Set([...answered, ...now.map(answerKey)])].slice(
    -ANSWERED_KEPT,
  );
}

export const answerKey = ({
  id,
  mark,
}: Pick<StoredMessageItem, 'id' | 'mark'>): string =>
  JSON.stringify([id, mark]);
