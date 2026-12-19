import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { cpuSecondsOf, stepsOf } from '../perf/full-check-steps.mjs';

describe('stepsOf', () => {
  it('splits the full-check script at each &&', () => {
    assert.deepEqual(
      stepsOf('pnpm -s build && pnpm -s check-types&&pnpm -s lint'),
      ['pnpm -s build', 'pnpm -s check-types', 'pnpm -s lint'],
    );
  });
});

describe('cpuSecondsOf', () => {
  it('adds the user and system seconds time -p printed last', () => {
    const output = 'task output\nreal 12.50\nuser 30.25\nsys 4.10\n';
    assert.equal(cpuSecondsOf(output), 34.4);
  });

  it('reads zero from output that carries no timing', () => {
    assert.equal(cpuSecondsOf('no timing here'), 0);
  });
});
