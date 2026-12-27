import type { Kysely } from 'kysely';

import type { DatabaseMigration } from '../migrations.types';
import { columnsByTable } from './rename-columns';

interface Rows {
  tasks: { id: string; project_id: string; labels: string; type: string };
  label_instructions: {
    label: string;
    project_id: string | null;
    deleted_at: number | string | null;
  };
  task_labels_before: { task_id: string; labels: string };
}

type MigratedType = 'bug' | 'feature' | 'improvement' | 'research' | 'task';

/** The first line with a label of the card decides its type. */
const TYPE_BY_LABEL: readonly (readonly [MigratedType, readonly string[]])[] = [
  ['bug', ['bug', 'debug']],
  ['feature', ['feature']],
  ['improvement', ['improvement', 'enhancement', 'redesign']],
  ['research', ['research', 'plan', 'investigation']],
];
const BATCH = 400;

/** `labelKey` of tasks/utils/label-match.ts as it was when this step shipped. */
function keyOf(label: string): string {
  const plain = label.trim().toLowerCase().replace(/\s+/g, ' ');
  return plain.length > 3 && plain.endsWith('s') && !plain.endsWith('ss')
    ? plain.slice(0, -1)
    : plain;
}

export function typeFromLabels(labels: readonly string[]): MigratedType {
  const keys = labels.map(keyOf);
  const found = TYPE_BY_LABEL.find(([, names]) =>
    names.some((name) => keys.includes(name)),
  );
  if (found !== undefined) {
    return found[0];
  }
  return keys.length === 1 && keys[0] === 'design' ? 'improvement' : 'task';
}

function labelsIn(raw: string | null): string[] {
  try {
    const parsed: unknown = JSON.parse(raw ?? '[]');
    return Array.isArray(parsed)
      ? parsed.filter((label): label is string => typeof label === 'string')
      : [];
  } catch {
    return [];
  }
}

/**
 * Every card gets a type, read off the labels it carried while labels were the
 * only way to say it. A label that only repeats the type comes off, unless it
 * carries instructions an agent would stop receiving; what the card had is kept
 * in `task_labels_before`.
 */
export const taskTypes: DatabaseMigration = {
  id: '0010-task-types',
  kind: 'database',
  async up({ db }) {
    const columns = await columnsByTable(db);
    const tasks = columns.get('tasks');
    if (tasks === undefined || tasks.has('type')) {
      return;
    }
    await db.schema
      .alterTable('tasks')
      .addColumn('type', 'text', (column) => column.notNull().defaultTo('task'))
      .execute();
    if (!columns.has('task_labels_before')) {
      await db.schema
        .createTable('task_labels_before')
        .addColumn('task_id', 'text', (column) => column.primaryKey())
        .addColumn('labels', 'text', (column) => column.notNull())
        .execute();
    }
    const rows = db as unknown as Kysely<Rows>;
    const instructed = columns.has('label_instructions')
      ? await rows
          .selectFrom('label_instructions')
          .select(['label', 'project_id'])
          .where('deleted_at', 'is', null)
          .execute()
      : [];
    const cards = await rows
      .selectFrom('tasks')
      .select(['id', 'project_id', 'labels'])
      .where('labels', '!=', '[]')
      .execute();
    const byType = new Map<MigratedType, string[]>();
    for (const card of cards) {
      const labels = labelsIn(card.labels);
      const type = typeFromLabels(labels);
      if (type !== 'task') {
        byType.set(type, [...(byType.get(type) ?? []), card.id]);
      }
      const kept = labels.filter(
        (label) =>
          keyOf(label) !== type ||
          instructed.some(
            (row) =>
              keyOf(row.label) === keyOf(label) &&
              (row.project_id === null || row.project_id === card.project_id),
          ),
      );
      if (kept.length < labels.length) {
        await rows
          .insertInto('task_labels_before')
          .values({ task_id: card.id, labels: card.labels })
          .execute();
        await rows
          .updateTable('tasks')
          .set({ labels: JSON.stringify(kept) })
          .where('id', '=', card.id)
          .execute();
      }
    }
    for (const [type, ids] of byType) {
      for (let at = 0; at < ids.length; at += BATCH) {
        await rows
          .updateTable('tasks')
          .set({ type })
          .where('id', 'in', ids.slice(at, at + BATCH))
          .execute();
      }
    }
  },
  async down({ db }) {
    const columns = await columnsByTable(db);
    const rows = db as unknown as Kysely<Rows>;
    if (columns.has('task_labels_before')) {
      for (const { task_id: id, labels } of await rows
        .selectFrom('task_labels_before')
        .selectAll()
        .execute()) {
        await rows
          .updateTable('tasks')
          .set({ labels })
          .where('id', '=', id)
          .execute();
      }
      await db.schema.dropTable('task_labels_before').execute();
    }
    if (columns.get('tasks')?.has('type') === true) {
      await db.schema.alterTable('tasks').dropColumn('type').execute();
    }
  },
};
