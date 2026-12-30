import { describe, expect, it } from 'vitest';

import { DEFAULT_SUGGESTED_REPLIES } from '../shared/contracts';
import { suggestedRepliesConfigOf } from './suggested-replies-config-push';

describe('suggestedRepliesConfigOf', () => {
  it('is on until the user says otherwise, with no model of its own', () => {
    expect(suggestedRepliesConfigOf(DEFAULT_SUGGESTED_REPLIES)).toEqual({
      enabled: true,
      writer: null,
      chosen: null,
    });
    expect(
      suggestedRepliesConfigOf({
        ...DEFAULT_SUGGESTED_REPLIES,
        enabled: false,
      }),
    ).toMatchObject({ enabled: false });
  });

  it('hands over the chosen model and how it runs, without the name the screen keeps for it', () => {
    const chosen = {
      agent: 'claude',
      model: 'haiku',
      effort: 'high',
      modelParameters: { fastMode: 'on' },
      configDir: '/work',
    } as const;
    expect(
      suggestedRepliesConfigOf({
        enabled: null,
        writer: 'chosen',
        chosen: { ...chosen, modelName: 'Haiku 5.5' },
      }).chosen,
    ).toEqual(chosen);
  });
});
