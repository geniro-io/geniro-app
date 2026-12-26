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
});
