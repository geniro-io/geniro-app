import { describe, expect, it } from 'vitest';

import type { CommandCenterColumn } from '../command-center.types';
import { workReturned } from './work-returned';

type Run = Parameters<typeof workReturned>[0];

const RESTING: Run = {
  status: 'completed',
  awaiting: null,
  holdingFor: 0,
  subagentsOut: 0,
  monitorsOpen: 0,
  scriptWaits: [],
  shellsOpen: 0,
  resetWakes: [],
};

describe('workReturned', () => {
  it.each<[string, Partial<Run>, CommandCenterColumn, boolean, boolean]>([
    ['finished with an outcome', {}, 'done', false, true],
    ['finished and recorded no outcome', {}, 'idle', false, true],
    ['opened a pull request', {}, 'in_review', false, true],
    ['failed', { status: 'failed' }, 'idle', false, true],
    ['stopped', { status: 'cancelled' }, 'idle', false, true],
    ['works', { status: 'running' }, 'working', false, false],
    ['asks the user', { awaiting: 'question' }, 'waiting', false, false],
    ['watches something', { monitorsOpen: 1 }, 'working', false, false],
    ['waits on a sub-agent', { subagentsOut: 1 }, 'working', false, false],
    [
      'runs a command and marked no answer',
      { shellsOpen: 1 },
      'working',
      false,
      false,
    ],
    [
      'left a server and marked its answer',
      { shellsOpen: 1 },
      'working',
      true,
      true,
    ],
    [
      'left a server and recorded its outcome',
      { shellsOpen: 1 },
      'done',
      false,
      true,
    ],
    [
      'failed on a limit and goes on when it resets',
      {
        status: 'failed',
        resetWakes: [
          {
            instant: 1,
            continuesAt: 1,
            resetsAt: '',
            callIds: [],
            members: [],
          },
        ],
      },
      'idle',
      false,
      false,
    ],
  ])('a thread that %s', (_what, over, column, declared, returned) => {
    expect(workReturned({ ...RESTING, ...over }, column, declared)).toBe(
      returned,
    );
  });
});
