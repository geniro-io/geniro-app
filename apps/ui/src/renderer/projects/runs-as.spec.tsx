import { describe, expect, it } from 'vitest';

import { PUBLISHED_IDENTITIES } from '../__fixtures__/agent-identities';
import { aProject } from '../__fixtures__/projects';
import { aSavedAgent } from '../__fixtures__/saved-agents';
import { runsAsLabel } from './runs-as';

describe('runsAsLabel', () => {
  it('names the team or saved agent that works there, else says nobody', () => {
    const teams = [{ slug: 'ship-it', name: 'Ship it' }];
    const agents = [aSavedAgent('ada')];
    const names = PUBLISHED_IDENTITIES;

    expect(
      runsAsLabel(aProject({ teamSlug: 'ship-it' }), teams, names, agents),
    ).toBe('Ship it');
    expect(
      runsAsLabel(aProject({ teamSlug: 'gone' }), teams, names, agents),
    ).toBe('gone');
    expect(
      runsAsLabel(aProject({ agentId: 'ada' }), teams, names, agents),
    ).toBe('Ada');
    expect(runsAsLabel(aProject(), teams, names, agents)).toBe('Nobody');
  });
});
