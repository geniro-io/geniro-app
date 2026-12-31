import { describe, expect, it } from 'vitest';

import {
  backgroundJob,
  JOBS_NOW,
  LIMIT_HOLD,
} from '../__fixtures__/background-jobs';
import { formatDayTime } from '../chats/relative-time';
import {
  backgroundJobMeta,
  backgroundJobResult,
  backgroundJobThread,
  backgroundJobWaitsForReview,
} from './background-job-labels';

describe('backgroundJobResult', () => {
  it('says what a finished lessons run filed', () => {
    expect(backgroundJobResult(backgroundJob())).toBe(
      '2 lessons saved · 1 lesson waiting for review',
    );
    expect(
      backgroundJobResult(
        backgroundJob({
          lessons: { saved: 1, waiting: 0, dropped: 2, notSaved: 0 },
        }),
      ),
    ).toBe('1 lesson saved · 2 lessons dropped');
    expect(
      backgroundJobResult(
        backgroundJob({
          lessons: { saved: 0, waiting: 0, dropped: 0, notSaved: 1 },
        }),
      ),
    ).toBe('1 lesson not saved');
  });

  it('says why a run failed', () => {
    expect(
      backgroundJobResult(
        backgroundJob({
          status: 'failed',
          error: "You've hit your weekly limit",
          lessons: null,
        }),
      ),
    ).toBe("You've hit your weekly limit");
    expect(
      backgroundJobResult(
        backgroundJob({ status: 'failed', error: null, lessons: null }),
      ),
    ).toBe('Failed');
  });

  it('says until when a queued job waits for its account, and nothing of what an earlier try cost', () => {
    const waiting = backgroundJob({
      status: 'queued',
      wait: LIMIT_HOLD,
      endedAt: null,
      lessons: null,
    });
    expect(backgroundJobResult(waiting, JOBS_NOW)).toBe(
      `Waits until ${formatDayTime(new Date(LIMIT_HOLD.resetsAt!))}`,
    );
    expect(backgroundJobMeta(waiting, JOBS_NOW, 'Claude · Default')).toBe(
      'Claude · Default · 10m ago',
    );
  });
});

describe('backgroundJobMeta', () => {
  it('leaves out a figure nothing reported, never writing $0', () => {
    const meta = backgroundJobMeta(
      backgroundJob({ costUsd: null, durationMs: null }),
      JOBS_NOW,
    );

    expect(meta).toBe('9m ago');
  });
});

describe('backgroundJobThread and backgroundJobWaitsForReview', () => {
  it('names a thread with no title and offers review only when lessons wait', () => {
    expect(backgroundJobThread(backgroundJob({ title: null }))).toBe(
      'Untitled chat',
    );
    expect(backgroundJobWaitsForReview(backgroundJob())).toBe(true);
    expect(
      backgroundJobWaitsForReview(
        backgroundJob({
          lessons: { saved: 1, waiting: 0, dropped: 0, notSaved: 0 },
        }),
      ),
    ).toBe(false);
  });
});
