import {
  EPIC_OPEN_TASKS_MAX,
  type EpicPlanItem,
  type PlanEpicArgs,
} from '../epics.types';
import { isClosedStatus, type TaskStatus, type TaskType } from '../tasks.types';
import { labelKey, toExistingLabels } from './label-match';
import { typeNamedBy } from './task-types';

export type PlanWorker = Pick<
  EpicPlanItem,
  'teamSlug' | 'agentId' | 'agentKind'
>;

export const NO_WORKER: PlanWorker = {
  teamSlug: null,
  agentId: null,
  agentKind: null,
};

/** A task the epic holds, as a plan is read against it. */
export interface EpicTaskFacts {
  id: string;
  number: number | null;
  key: string | null;
  type: TaskType;
  title: string;
  description: string | null;
  labels: readonly string[];
  status: TaskStatus;
  waitsFor: readonly string[];
  worker: PlanWorker;
  /** An agent works it, or has worked it: a plan cannot drop it. */
  started: boolean;
}

export type PlanReading =
  | { ok: true; items: EpicPlanItem[]; cancels: string[]; adds: number }
  | { ok: false; reason: string };

/**
 * An agent's plan read against what the epic holds. `tasks` is the whole
 * composition, so an open task it leaves out is one the approval cancels.
 */
export function readEpicPlan(input: {
  asked: PlanEpicArgs['tasks'];
  held: readonly EpicTaskFacts[];
  /** Labels that carry instructions, which may stand beside a type of the same name. */
  instructedLabels: readonly string[];
  /** Who `works_on_it` names; null for nobody. */
  workerNamed: (name: string) => PlanWorker | null;
}): PlanReading {
  const { asked, held, instructedLabels, workerNamed } = input;
  const heldBy = (name: string): EpicTaskFacts | undefined =>
    held.find(
      (task) =>
        task.id === name || task.key?.toLowerCase() === name.toLowerCase(),
    );
  const no = (reason: string): PlanReading => ({ ok: false, reason });
  const instructed = new Set(instructedLabels.map(labelKey));
  const refs = new Set<string>();
  const kept = new Set<string>();
  const items: EpicPlanItem[] = [];

  for (const [index, line] of asked.entries()) {
    const at = `tasks[${index}]`;
    if (line.task !== undefined) {
      const task = heldBy(line.task);
      if (task === undefined) {
        return no(
          `${at}: ${line.task} is not a task of this initiative. If the user asked for it there, put it in first with update_task({task: "${line.task}", epic}) and propose again`,
        );
      }
      if (kept.has(task.id)) {
        return no(`${at}: ${line.task} is named twice`);
      }
      const rewritten = (
        [
          'ref',
          'type',
          'title',
          'description',
          'labels',
          'works_on_it',
        ] as const
      ).filter((field) => line[field] !== undefined);
      if (rewritten.length > 0) {
        return no(
          `${at}: a task that exists is only kept or told what it waits for; drop ${rewritten.join(', ')} (update_task changes a card's own fields)`,
        );
      }
      kept.add(task.id);
      items.push({
        key: task.id,
        taskId: task.id,
        number: task.number,
        type: task.type === 'epic' ? 'task' : task.type,
        title: task.title,
        description: null,
        labels: [...task.labels],
        waitsFor: line.waits_for ?? [...task.waitsFor],
        ...task.worker,
        changed: false,
      });
      continue;
    }
    if (line.title === undefined || line.type === undefined) {
      return no(`${at}: a new task needs \`type\` and \`title\``);
    }
    const key = line.ref ?? `new-${index + 1}`;
    if (refs.has(key) || heldBy(key) !== undefined) {
      return no(`${at}: ref "${key}" is already taken`);
    }
    const { labels } = toExistingLabels(
      line.labels ?? [],
      new Map(),
      instructedLabels,
    );
    const named = labels.find(
      (label) =>
        typeNamedBy(label) !== null && !instructed.has(labelKey(label)),
    );
    if (named !== undefined) {
      return no(
        `${at}: "${named}" is a type, not a label: pass type "${typeNamedBy(named)}"`,
      );
    }
    const asked = line.works_on_it ?? null;
    const worker = asked === null ? NO_WORKER : workerNamed(asked);
    if (worker === null) {
      return no(
        `${at}: works_on_it "${line.works_on_it}" is no team, saved agent or CLI; board_vocabulary lists them`,
      );
    }
    refs.add(key);
    items.push({
      key,
      taskId: null,
      number: null,
      type: line.type,
      title: line.title,
      description: line.description === undefined ? null : line.description,
      labels,
      waitsFor: line.waits_for ?? [],
      ...worker,
      changed: false,
    });
  }

  const known = new Set(items.map((item) => item.key));
  for (const item of items) {
    const waits: string[] = [];
    for (const name of item.waitsFor) {
      const key = refs.has(name) ? name : heldBy(name)?.id;
      if (key === undefined) {
        return no(
          `"${item.title}" waits for "${name}", which this plan does not name`,
        );
      }
      if (!known.has(key)) {
        const closed = held.some(
          (task) => task.id === key && isClosedStatus(task.status),
        );
        if (closed) {
          continue;
        }
        return no(
          `"${item.title}" waits for "${name}", which this plan leaves out`,
        );
      }
      if (key === item.key) {
        return no(`"${item.title}" waits for itself`);
      }
      waits.push(key);
    }
    item.waitsFor = [...new Set(waits)];
    const before = held.find((task) => task.id === item.taskId);
    item.changed =
      before !== undefined &&
      !sameSet(
        item.waitsFor,
        before.waitsFor.filter((id) => known.has(id)),
      );
    if (
      item.changed &&
      (before?.started === true || isClosedStatus(before!.status))
    ) {
      return no(
        `"${item.title}" has started, so what it waits for cannot change`,
      );
    }
  }
  const loop = loopIn(items);
  if (loop !== null) {
    return no(`these tasks wait for each other: ${loop.join(' → ')}`);
  }

  const missing = held.filter(
    (task) => !kept.has(task.id) && !isClosedStatus(task.status),
  );
  const started = missing.filter((task) => task.started);
  if (started.length > 0) {
    return no(
      `${started.map((task) => task.key ?? task.title).join(', ')} already started, so the plan must keep it`,
    );
  }
  const open = items.filter((item) => {
    const task = held.find((card) => card.id === item.taskId);
    return task === undefined || !isClosedStatus(task.status);
  });
  if (open.length > EPIC_OPEN_TASKS_MAX) {
    return no(
      `${open.length} open tasks, and a plan holds at most ${EPIC_OPEN_TASKS_MAX}: make them larger, or leave a part for another initiative`,
    );
  }
  return {
    ok: true,
    items,
    cancels: missing.map((task) => task.id),
    adds: items.filter((item) => item.taskId === null).length,
  };
}

function sameSet(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((value) => b.includes(value));
}

function loopIn(items: readonly EpicPlanItem[]): string[] | null {
  const byKey = new Map(items.map((item) => [item.key, item]));
  const settled = new Set<string>();
  const walk = (key: string, path: readonly string[]): string[] | null => {
    if (path.includes(key)) {
      return [...path.slice(path.indexOf(key)), key].map(
        (step) => `"${byKey.get(step)?.title ?? step}"`,
      );
    }
    if (settled.has(key)) {
      return null;
    }
    for (const next of byKey.get(key)?.waitsFor ?? []) {
      const found = walk(next, [...path, key]);
      if (found !== null) {
        return found;
      }
    }
    settled.add(key);
    return null;
  };
  for (const item of items) {
    const found = walk(item.key, []);
    if (found !== null) {
      return found;
    }
  }
  return null;
}
