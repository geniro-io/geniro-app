import { describe, expect, it } from 'vitest';

import type { StageProgress } from '../../agents/chat.types';
import { member } from '../__tests__/team-builders';
import type { TeamStage } from '../teams.types';
import { foldStages } from './stage-fold';
import { moveReply, stageMapPrompt } from './stage-text';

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

function onBuild(summary = 'planned it'): StageProgress {
  return foldStages(STAGES, [
    {
      action: 'complete',
      stageId: 'plan',
      text: summary,
      by: { kind: 'agent', nodeId: 'ada' },
      at: '2026-11-01T10:00:00.000Z',
    },
  ]);
}

describe('stageMapPrompt', () => {
  it('names each stage’s responsible members, the first one leading', () => {
    const map = stageMapPrompt(STAGES, MEMBERS);
    expect(map).toContain('responsible: Bob (leads), Cy');
    expect(map).not.toContain('led by');
    expect(map).not.toContain("each stage's lead owns it end to end");
  });
});

describe('moveReply', () => {
  const progress = onBuild();
  const move = { action: 'complete' as const, stageId: 'plan' };

  it('never tells the mover the run is handed on', () => {
    expect(moveReply(STAGES, MEMBERS, move, progress, [])).not.toContain(
      'hands the run',
    );
  });
});
