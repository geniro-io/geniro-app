import { asRecord, parseJsonColumn } from '../../agents/utils/json-util';
import type { Task } from '../entity/task.entity';
import { boardToolArgs } from './board-tools';

/** A card's fields as `update_task` names them, kept to tell later which were changed since. */
export type CardFields = Readonly<Record<string, unknown>>;

/** What of an `update_task` call names its card and is no change of it. */
const NAMES_CARD: ReadonlySet<string> = new Set(['task', 'fromStatus']);

/** What the call names otherwise than the card does. */
const HELD_AS: Readonly<Record<string, keyof Task>> = {
  files: 'attachments',
  epic: 'parentId',
};

export function cardFieldsOf(card: Task): CardFields {
  const held = card as unknown as Record<string, unknown>;
  return Object.fromEntries(
    [...boardToolArgs('update_task'), 'parentId']
      .filter((field) => !NAMES_CARD.has(field))
      .map((field) => [field, held[HELD_AS[field] ?? field] ?? null]),
  );
}

export function readCardFields(stored: string): CardFields {
  return asRecord(parseJsonColumn(stored)) ?? {};
}

/** Which of these fields are no longer as they were `before`. */
export function changedSince(
  fields: readonly string[],
  before: CardFields,
  card: Task,
): string[] {
  const now = cardFieldsOf(card);
  return fields.filter(
    (field) => field in now && (before[field] ?? null) !== now[field],
  );
}

export function without<T extends object>(
  fields: T,
  left: readonly string[],
): Partial<T> {
  return Object.fromEntries(
    Object.entries(fields).filter(([field]) => !left.includes(field)),
  ) as Partial<T>;
}
