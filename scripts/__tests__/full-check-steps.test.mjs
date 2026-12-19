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
  it('adds the user and system seconds of the timing the step ends with', () => {
    const output = 'task output\nreal 12.50\nuser 30.25\nsys 4.10\n';
    assert.equal(cpuSecondsOf(output), 34.4);
  });

  it('ignores user and sys lines the step itself printed before its timing', () => {
    const output =
      'user 12\nsys 20\nuser 7\nreal 12.50\nuser 30.25\nsys 4.10\n';
    assert.equal(cpuSecondsOf(output), 34.4);
  });

  it('reads no time, not zero, from output that carries no timing', () => {
    assert.equal(cpuSecondsOf('no timing here'), null);
    assert.equal(
      cpuSecondsOf('real 1.00\nuser 2.00\nsys 3.00\nand then more'),
      null,
    );
  });
});
