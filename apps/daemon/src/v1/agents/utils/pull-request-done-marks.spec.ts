import { describe, expect, it } from 'vitest';

import type { RunPullRequestOutcomes } from '../chat.types';
import { doneMarksOf } from './pull-request-done-marks';

const outcome = (seq: number, at: string) => ({
  seq,
  at,
  draft: true,
  reviewRounds: 0,
  acceptance: 'not_yet' as const,
  questionsAsked: 0,
  summary: null,
  nodeId: 'manager',
});

describe('doneMarksOf', () => {
  it('dates a pull request done by the first outcome the run recorded for it', () => {
    const outcomes: RunPullRequestOutcomes = {
      owner: 'acme',
      repo: 'app',
      number: 8700,
      url: 'https://github.com/acme/app/pull/8700',
      changesRequestedRounds: 0,
      msToAccepted: null,
      outcomes: [
        outcome(90, '2026-11-20T10:00:00.000Z'),
        outcome(40, '2026-11-20T09:30:00.000Z'),
      ],
    };

    expect(doneMarksOf(outcomes)).toEqual([
      {
        seq: 40,
        at: '2026-11-20T09:30:00.000Z',
        source: 'record_outcome',
        memberId: 'manager',
      },
    ]);
  });

  it('marks none the run recorded no outcome for', () => {
    expect(doneMarksOf(undefined)).toEqual([]);
  });
});
