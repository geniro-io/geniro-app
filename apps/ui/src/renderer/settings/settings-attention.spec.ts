import { describe, expect, it } from 'vitest';

import {
  settingsWaitingCounts,
  settingsWaitingTitles,
} from './settings-attention';

describe('settingsWaitingCounts', () => {
  it('sums General, Agents (updates and sign-ins) and Memory into the total', () => {
    expect(
      settingsWaitingCounts({
        cliUpdatesAvailable: 0,
        cliSignInsNeeded: 1,
        memoryWaiting: 3,
        suggestedRepliesNeedUser: true,
      }),
    ).toEqual({ general: 1, agents: 1, memory: 3, total: 5 });
  });

  it('counts a Memory reading that has not landed as nothing', () => {
    expect(
      settingsWaitingCounts({
        cliUpdatesAvailable: 0,
        cliSignInsNeeded: 0,
        memoryWaiting: null,
        suggestedRepliesNeedUser: false,
      }),
    ).toEqual({ general: 0, agents: 0, memory: 0, total: 0 });
  });
});

describe('settingsWaitingTitles', () => {
  it('names what waits, in the order of the menu', () => {
    const titles = settingsWaitingTitles({
      cliUpdatesAvailable: 2,
      cliSignInsNeeded: 1,
      memoryWaiting: 3,
      suggestedRepliesNeedUser: true,
    });

    expect(titles.agents).toBe(
      '2 agent updates available · 1 account needs sign-in',
    );
    expect(titles.total).toBe(
      'Suggested replies need a model · 2 agent updates available · 1 account needs sign-in · 3 waiting for your review',
    );
  });

  it('leaves out a part with nothing waiting', () => {
    expect(
      settingsWaitingTitles({
        cliUpdatesAvailable: 0,
        cliSignInsNeeded: 2,
        memoryWaiting: 0,
        suggestedRepliesNeedUser: false,
      }).total,
    ).toBe('2 accounts need sign-in');
  });
});
