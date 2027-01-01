import { describe, expect, it } from 'vitest';

import {
  lessonExtractionTitle,
  lessonTypicalDetail,
  lessonTypicalLabel,
  segmentTitle,
} from './lesson-labels';

const TYPICAL = {
  runs: 7,
  usd: 0.28,
  durationMs: 34_000,
  model: 'claude-sonnet-5-5',
  sameModel: true,
};

describe('lessonTypicalLabel', () => {
  it('never shows $0 for a cost no run reported', () => {
    const label = lessonTypicalLabel({ ...TYPICAL, usd: null }, 'Sonnet 5.5');

    expect(label).toBe('Usually ~34s on Sonnet 5.5; cost not reported');
    expect(label).not.toContain('$');
  });

  it('says no run reported either figure when none did', () => {
    expect(
      lessonTypicalLabel({ ...TYPICAL, usd: null, durationMs: null }, null),
    ).toBe('Cost not reported by the last 7 runs');
  });
});

describe('lessonTypicalDetail', () => {
  it('says one run in the singular, and keeps the cost note', () => {
    expect(lessonTypicalDetail({ ...TYPICAL, runs: 1 }, 'Sonnet 5.5')).toBe(
      'Usually ~$0.28 and ~34s — median of the last run on Sonnet 5.5',
    );
    expect(lessonTypicalDetail({ ...TYPICAL, usd: null }, 'Sonnet 5.5')).toBe(
      'Usually ~34s — median of the last 7 runs on Sonnet 5.5; cost not reported',
    );
  });

  it('says no run reported either figure when none did', () => {
    expect(
      lessonTypicalDetail({ ...TYPICAL, usd: null, durationMs: null }, null),
    ).toBe('Cost not reported by the last 7 runs');
  });
});

describe('lessonExtractionTitle', () => {
  it('says a second model checks each lesson only when the daemon will check', () => {
    expect(
      lessonExtractionTitle(
        {
          check: {
            agentKind: 'claude',
            model: 'claude-opus-5-5',
            tokens: 9000,
            usd: 0.27,
          },
          typical: null,
        },
        null,
      ),
    ).toBe(
      'After archiving, a background agent (the default model) reads the chat and saves up to 3 lessons to memory for future agents. A second model checks each lesson it finds. Progress shows in the top bar. Cost not measured yet — no extraction has finished so far.',
    );
  });
});

describe('segmentTitle', () => {
  it('names an untitled chat for a missing or blank title', () => {
    expect(segmentTitle({ sourceTitle: null })).toBe('Untitled chat');
    expect(segmentTitle({ sourceTitle: '' })).toBe('Untitled chat');
    expect(segmentTitle({ sourceTitle: '   ' })).toBe('Untitled chat');
  });
});
