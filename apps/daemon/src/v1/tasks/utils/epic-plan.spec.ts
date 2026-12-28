import { describe, expect, it } from 'vitest';

import type { PlanEpicArgs } from '../epics.types';
import { type EpicTaskFacts, NO_WORKER, readEpicPlan } from './epic-plan';

const held = (
  over: Partial<EpicTaskFacts> & { id: string },
): EpicTaskFacts => ({
  number: null,
  key: null,
  type: 'task',
  title: over.id,
  description: null,
  labels: [],
  status: 'todo',
  waitsFor: [],
  worker: NO_WORKER,
  started: false,
  ...over,
});

const read = (
  asked: PlanEpicArgs['tasks'],
  tasks: readonly EpicTaskFacts[] = [],
  instructed: readonly string[] = [],
) =>
  readEpicPlan({
    asked,
    held: tasks,
    instructedLabels: instructed,
    workerNamed: (name) =>
      name === 'rosa' ? { ...NO_WORKER, agentId: name } : null,
  });

const refusal = (reading: ReturnType<typeof read>): string =>
  reading.ok ? 'accepted' : reading.reason;

describe('readEpicPlan', () => {
  it('gives a task to the saved agent the plan names, and refuses a name nobody has', () => {
    const asked = (name: string) =>
      read([{ type: 'task', title: 'A', works_on_it: name }]);
    expect(asked('rosa')).toMatchObject({
      ok: true,
      items: [{ teamSlug: null, agentId: 'rosa', agentKind: null }],
    });
    expect(refusal(asked('ghost'))).toContain('works_on_it "ghost"');
  });

  it('reads new tasks with what they wait for by ref, and cancels the open task it leaves out', () => {
    const reading = read(
      [
        { task: 'WEB-41' },
        { ref: 'a', type: 'feature', title: 'A', waits_for: ['web-41'] },
        { type: 'task', title: 'B', waits_for: ['a'] },
      ],
      [
        held({ id: 't1', key: 'WEB-41' }),
        held({ id: 't2', key: 'WEB-42' }),
        held({ id: 't3', key: 'WEB-43', status: 'done', started: true }),
      ],
    );
    expect(reading).toMatchObject({ ok: true, adds: 2, cancels: ['t2'] });
    expect(reading.ok && reading.items.map((item) => item.waitsFor)).toEqual([
      [],
      ['t1'],
      ['a'],
    ]);
  });

  it('refuses a plan that drops a started task', () => {
    expect(
      refusal(
        read(
          [{ type: 'task', title: 'New' }],
          [
            held({
              id: 't1',
              key: 'WEB-41',
              started: true,
              status: 'in_progress',
            }),
          ],
        ),
      ),
    ).toContain('WEB-41 already started');
  });

  it('refuses tasks that wait for each other', () => {
    expect(
      refusal(
        read([
          { ref: 'a', type: 'task', title: 'A', waits_for: ['b'] },
          { ref: 'b', type: 'task', title: 'B', waits_for: ['a'] },
        ]),
      ),
    ).toContain('wait for each other');
  });

  it('refuses a card of another epic or board', () => {
    expect(refusal(read([{ task: 'WEB-99' }]))).toContain(
      'not a task of this initiative',
    );
  });

  it('refuses more open tasks than a phone shows, and counts closed ones out', () => {
    const many = Array.from({ length: 21 }, (_, index) => ({
      type: 'task' as const,
      title: `T${index}`,
    }));
    expect(refusal(read(many))).toContain('21 open tasks');
    expect(
      read(
        [{ task: 'd' }, ...many.slice(1)],
        [held({ id: 'd', status: 'done', started: true })],
      ).ok,
    ).toBe(true);
  });

  it('refuses a label that names a type, unless the label carries instructions', () => {
    const asked = [{ type: 'task' as const, title: 'A', labels: ['Bugs'] }];
    expect(refusal(read(asked))).toContain('type "bug"');
    expect(read(asked, [], ['Bug'])).toMatchObject({
      ok: true,
      items: [{ labels: ['Bug'] }],
    });
  });
});
