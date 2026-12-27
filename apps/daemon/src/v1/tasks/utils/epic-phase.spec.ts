import { describe, expect, it } from 'vitest';

import {
  type EpicFacts,
  epicNeedsOf,
  epicPhaseOf,
  epicSteps,
} from './epic-phase';

const facts = (over: Partial<EpicFacts>): EpicFacts => ({
  status: 'in_progress',
  planning: false,
  proposed: false,
  criteria: 1,
  tasks: [],
  check: null,
  ...over,
});
const done = { status: 'done' } as const;
const open = { status: 'todo' } as const;
const canceled = { status: 'canceled' } as const;

describe('epicPhaseOf', () => {
  it.each([
    [facts({}), 'draft', null],
    [facts({ planning: true }), 'planning', null],
    [facts({ planning: true, proposed: true }), 'plan_ready', 'approve'],
    [facts({ tasks: [done, open] }), 'working', null],
    [facts({ tasks: [done, open], proposed: true }), 'working', 'approve'],
    [
      facts({ tasks: [done, canceled], check: 'queued' }),
      'check_waiting',
      null,
    ],
    [facts({ tasks: [done], check: 'running' }), 'checking', null],
    [facts({ tasks: [done], check: 'failed' }), 'check_waiting', 'check'],
    [facts({ tasks: [done], check: 'finished' }), 'checked', 'check'],
    [facts({ tasks: [done], criteria: 0 }), 'checked', 'check'],
    [facts({ status: 'done', proposed: true }), 'done', null],
  ] as const)('reads %o as %s, waiting for %s', (epic, phase, needs) => {
    expect(epicPhaseOf(epic)).toBe(phase);
    expect(epicNeedsOf(epic, phase)).toBe(needs);
  });
});

describe('epicSteps', () => {
  it('puts a task one step past the latest it waits for, and ends on a loop', () => {
    const steps = epicSteps([
      { id: 'a', waitsFor: ['outside'] },
      { id: 'b', waitsFor: ['a'] },
      { id: 'c', waitsFor: ['a', 'b'] },
      { id: 'x', waitsFor: ['y'] },
      { id: 'y', waitsFor: ['x'] },
    ]);
    expect(['a', 'b', 'c'].map((id) => steps.get(id))).toEqual([1, 2, 3]);
    expect(steps.size).toBe(5);
  });
});
