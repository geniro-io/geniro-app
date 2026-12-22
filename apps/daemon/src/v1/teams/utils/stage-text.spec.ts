import { describe, expect, it } from 'vitest';

import { member } from '../__tests__/team-builders';
import type { TeamStage } from '../teams.types';
import { stageMapPrompt } from './stage-text';

const MEMBERS = [
  member('ada', { name: 'Ada' }),
  member('bob', { name: 'Bob' }),
  member('cy', { name: 'Cy' }),
];

const STAGES: TeamStage[] = [
  {
    id: 'plan',
    title: 'Plan',
    goal: 'a plan',
    responsible: ['ada'],
    next: ['build'],
  },
  {
    id: 'build',
    title: 'Build',
    howToWork: 'Small commits.',
    goal: 'built',
    responsible: ['bob', 'cy'],
    next: ['review', 'ship'],
  },
  { id: 'review', title: 'Review', goal: 'approved', responsible: ['cy'] },
  { id: 'ship', title: 'Ship', goal: 'shipped' },
];

describe('stageMapPrompt', () => {
  it('names each stage’s responsible members, marking none as a lead', () => {
    const map = stageMapPrompt(STAGES, MEMBERS);
    expect(map).toContain('responsible: Bob, Cy');
    expect(map).not.toContain('led by');
    expect(map).not.toContain("each stage's lead owns it end to end");
  });
});
