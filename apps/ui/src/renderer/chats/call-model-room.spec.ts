import { describe, expect, it } from 'vitest';

import {
  MODEL_LEAST_EM,
  type ModelRoomFigures,
  modelRoomOf,
} from './call-model-room';

/** The call of the owner's screenshot: "Claude · 3/3 · Sonnet 5.5" over 436.1k / 1M, $41.57 and 13h 49m 13s. */
const SONNET: ModelRoomFigures = {
  line: 0,
  readings: 239.01,
  gap: 8,
  chipPadding: 14,
  badge: 66.04,
  chipGap: 3,
  model: 65.45,
  em: 11.5,
};

const BADGE_CHIP = SONNET.chipPadding + SONNET.badge;
const BESIDE = SONNET.readings + SONNET.gap;

describe('modelRoomOf', () => {
  it.each([
    [440, 'beside'],
    [430, 'beside'],
    [414, 'badge'],
    [390, 'badge'],
    [375, 'above'],
    [360, 'above'],
  ])(
    'judges the owner’s call by its room on a %i px phone: %s the readings',
    (phone, where) => {
      expect(modelRoomOf({ ...SONNET, line: phone - 32 - 24 })).toBe(where);
    },
  );

  it('keeps the badge beside the readings exactly while it fits, and sends the chip above them, model and all, once it does not', () => {
    expect(modelRoomOf({ ...SONNET, line: BESIDE + BADGE_CHIP + 0.01 })).toBe(
      'badge',
    );
    expect(modelRoomOf({ ...SONNET, line: BESIDE + BADGE_CHIP - 0.5 })).toBe(
      'above',
    );
  });

});
