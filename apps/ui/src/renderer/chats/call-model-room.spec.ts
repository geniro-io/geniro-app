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

  it('keeps the model exactly while it keeps its few letters', () => {
    const least = MODEL_LEAST_EM * SONNET.em;
    const line = BESIDE + BADGE_CHIP + SONNET.chipGap + least;
    expect(modelRoomOf({ ...SONNET, line: line + 0.01 })).toBe('beside');
    expect(modelRoomOf({ ...SONNET, line: line - 0.5 })).toBe('badge');
  });

  it('keeps the badge beside the readings exactly while it fits, and sends the chip above them, model and all, once it does not', () => {
    expect(modelRoomOf({ ...SONNET, line: BESIDE + BADGE_CHIP + 0.01 })).toBe(
      'badge',
    );
    expect(modelRoomOf({ ...SONNET, line: BESIDE + BADGE_CHIP - 0.5 })).toBe(
      'above',
    );
  });

  it('keeps a model that is shorter than the few letters when it fits whole', () => {
    const short = { ...SONNET, model: 30 };
    const line = BESIDE + BADGE_CHIP + SONNET.chipGap;
    expect(modelRoomOf({ ...short, line: line + 30.01 })).toBe('beside');
    expect(modelRoomOf({ ...short, line: line + 29 })).toBe('badge');
  });

  it('asks nothing of a row with no readings but the chip', () => {
    const line = BADGE_CHIP + SONNET.chipGap + 3.5 * SONNET.em;
    expect(modelRoomOf({ ...SONNET, readings: 0, line: line + 0.01 })).toBe(
      'beside',
    );
    expect(modelRoomOf({ ...SONNET, readings: 0, line: line - 1 })).toBe(
      'badge',
    );
  });

  it('leaves a chip that names the model alone its padding and the few letters, or a line above the readings', () => {
    const alone = { ...SONNET, badge: 0 };
    const line = 14 + 3.5 * 11.5 + alone.readings + alone.gap;
    expect(modelRoomOf({ ...alone, line })).toBe('beside');
    expect(modelRoomOf({ ...alone, line: line - 1 })).toBe('above');
  });
});
