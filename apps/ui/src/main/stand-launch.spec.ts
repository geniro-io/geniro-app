import { describe, expect, it } from 'vitest';

import { readStandLaunch } from './stand-launch';

const ID = 'stand-0123456789abcdef';

describe('readStandLaunch', () => {
  it('answers the launch a stand names beside its own userData', () => {
    expect(
      readStandLaunch({
        GENIRO_STAND_LAUNCH: ID,
        GENIRO_UI_USER_DATA: '/tmp/p',
      }),
    ).toBe(ID);
  });

  it("answers none for a user's app, which names no userData of its own", () => {
    expect(readStandLaunch({ GENIRO_STAND_LAUNCH: ID })).toBeNull();
    expect(readStandLaunch({})).toBeNull();
  });

  it('answers none for anything not shaped as a stand launch id', () => {
    for (const bad of [
      'stand-0123',
      'phone-0123456789abcdef',
      'stand-0123456789ABCDEF',
      `${ID}0`,
      '9333',
    ]) {
      expect(
        readStandLaunch({
          GENIRO_STAND_LAUNCH: bad,
          GENIRO_UI_USER_DATA: '/p',
        }),
      ).toBeNull();
    }
  });
});
