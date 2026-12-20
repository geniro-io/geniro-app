import { describe, expect, it } from 'vitest';

import {
  MODEL_LEAST_EM,
  modelHasRoom,
  type ModelRoomFigures,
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

describe('modelHasRoom', () => {
  it.each([
    [440, true],
    [430, true],
    [414, false],
    [390, false],
    [375, false],
    [360, false],
  ])(
    'judges the owner’s call by its room on a %i px phone (kept: %s)',
    (phone, kept) => {
      expect(modelHasRoom({ ...SONNET, line: phone - 32 - 24 })).toBe(kept);
    },
  );

  it('keeps the model exactly while it keeps its few letters', () => {
    const chip = SONNET.chipPadding + SONNET.badge + SONNET.chipGap;
    const room = SONNET.readings + SONNET.gap + chip;
    const least = MODEL_LEAST_EM * SONNET.em;
    expect(modelHasRoom({ ...SONNET, line: room + least + 0.01 })).toBe(true);
    expect(modelHasRoom({ ...SONNET, line: room + least - 0.5 })).toBe(false);
  });

  it('keeps a model that is shorter than the few letters when it fits whole', () => {
    const short = { ...SONNET, model: 30 };
    const room = 239.01 + 8 + 14 + 66.04 + 3;
    expect(modelHasRoom({ ...short, line: room + 30.01 })).toBe(true);
    expect(modelHasRoom({ ...short, line: room + 29 })).toBe(false);
  });

  it('asks nothing of a row with no readings but the chip', () => {
    expect(modelHasRoom({ ...SONNET, readings: 0, line: 124 })).toBe(true);
    expect(modelHasRoom({ ...SONNET, readings: 0, line: 123 })).toBe(false);
  });

  it('leaves a chip that names the model alone only its padding and the few letters', () => {
    const alone = { ...SONNET, badge: 0, readings: 0 };
    expect(modelHasRoom({ ...alone, line: 14 + 3.5 * 11.5 })).toBe(true);
    expect(modelHasRoom({ ...alone, line: 14 + 3.5 * 11.5 - 1 })).toBe(false);
  });
});
