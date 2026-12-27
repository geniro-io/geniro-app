import { describe, expect, it } from 'vitest';

import { readPlanEpicArgs } from './plan-epic.reader';

describe('readPlanEpicArgs', () => {
  it('reads a plan of kept and new tasks', () => {
    expect(
      readPlanEpicArgs({
        epic: 'WEB-40',
        base_revision: 1,
        done_when: ['The order goes through'],
        tasks: [
          { task: 'WEB-43' },
          {
            ref: 'a',
            type: 'task',
            title: 'Read carts',
            waits_for: ['WEB-43'],
          },
        ],
      }),
    ).toMatchObject({ ok: true });
  });

  it('refuses a plan with an epic in it, and one with no tasks', () => {
    const read = (tasks: unknown) =>
      readPlanEpicArgs({ epic: 'WEB-40', base_revision: 0, tasks });
    expect(read([{ type: 'epic', title: 'Inner' }]).ok).toBe(false);
    expect(read([]).ok).toBe(false);
  });
});
